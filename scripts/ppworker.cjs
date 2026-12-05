const { execSync } = require('child_process')
const fs = require('fs-extra')
const plist = require('plist')
const path = require('path')
const sharp = require('sharp')
const ppconfig = require('./ppconfig.json')

// 统一权限默认值
const DEFAULT_PERMS = {
  internet: true, download: true, location: false, camera: false,
  microphone: false, photos: false, storage: false, notification: false,
  contacts: false, calendar: false, bluetooth: false, sensors: false,
  phone: false, backgroundAudio: false, overlay: false, disableCache: false,
}

// 统一权限 -> Info.plist 用途描述键
const PERM_PLIST = {
  location: ['NSLocationWhenInUseUsageDescription', '需要使用定位功能'],
  camera: ['NSCameraUsageDescription', '需要使用摄像头'],
  microphone: ['NSMicrophoneUsageDescription', '需要使用麦克风'],
  photos: ['NSPhotoLibraryUsageDescription', '需要访问相册'],
  contacts: ['NSContactsUsageDescription', '需要访问通讯录'],
  calendar: ['NSCalendarsUsageDescription', '需要访问日历'],
  bluetooth: ['NSBluetoothAlwaysUsageDescription', '需要使用蓝牙'],
  sensors: ['NSMotionUsageDescription', '需要使用运动传感器'],
}

function resolvePerms(sectionPerm, phone) {
  const p = Object.assign({}, DEFAULT_PERMS, sectionPerm || {})
  if (phone) {
    if (!sectionPerm || !('camera' in sectionPerm)) p.camera = !!phone.camera
    if (!sectionPerm || !('microphone' in sectionPerm)) p.microphone = !!phone.microphone
    if (!sectionPerm || !('location' in sectionPerm)) p.location = !!phone.position
    if (!sectionPerm || !('phone' in sectionPerm)) p.phone = !!phone.callPhone
    if (!sectionPerm || !('backgroundAudio' in sectionPerm)) p.backgroundAudio = !!phone.backgroundPlay
    p.disableCache = !!(sectionPerm && sectionPerm.disableCache) || !!phone.clearCache
  }
  return p
}

// 按权限开关增删 Info.plist 用途描述与后台模式
function applyPlistPermissions(infoPlistData, perms) {
  Object.keys(PERM_PLIST).forEach((key) => {
    const [plistKey, defaultDesc] = PERM_PLIST[key]
    if (perms[key]) {
      if (!infoPlistData[plistKey]) infoPlistData[plistKey] = defaultDesc
    } else {
      delete infoPlistData[plistKey]
    }
  })
  // 后台音频
  if (perms.backgroundAudio) {
    if (!Array.isArray(infoPlistData.UIBackgroundModes) || !infoPlistData.UIBackgroundModes.includes('audio')) {
      infoPlistData.UIBackgroundModes = Array.isArray(infoPlistData.UIBackgroundModes) ? infoPlistData.UIBackgroundModes : []
      infoPlistData.UIBackgroundModes.push('audio')
    }
  } else {
    if (Array.isArray(infoPlistData.UIBackgroundModes)) {
      infoPlistData.UIBackgroundModes = infoPlistData.UIBackgroundModes.filter((m) => m !== 'audio')
    }
  }
}

const updateAppName = async (appName) => {
    // workerflow build app showName
    try {
        const plistPath = path.join(__dirname, '../PakePlus/Info.plist')
        execSync(
            `plutil -replace CFBundleDisplayName -string "${appName}" "${plistPath}"`
        )
        // await fs.writeFile(projectPbxprojPath, content)
        console.log(`✅ Updated app_name to: ${appName}`)
    } catch (error) {
        console.error('❌ Error updating app name:', error)
    }
}

// update ContentView.swift
const updateContentView = async (safeArea) => {
    try {
        // Assuming ContentView.swift
        const contentViewPath = path.join(
            __dirname,
            '../PakePlus/ContentView.swift'
        )
        let content = await fs.readFile(contentViewPath, 'utf8')
        if (safeArea === 'all') {
            console.log('safeArea is all')
        } else if (safeArea === 'top') {
            console.log('safeArea is top')
            content = content.replace(
                /edges: \[\]/,
                `edges: [.leading, .trailing, .bottom]`
            )
        } else if (safeArea === 'bottom') {
            console.log('safeArea is bottom')
            content = content.replace(
                /edges: \[\]/,
                `edges: [.top, .leading, .trailing]`
            )
        } else if (safeArea === 'left') {
            console.log('safeArea is left')
            content = content.replace(
                /edges: \[\]/,
                `edges: [.top, .trailing, .bottom]`
            )
        } else if (safeArea === 'right') {
            console.log('safeArea is right')
            content = content.replace(
                /edges: \[\]/,
                `edges: [.top, .leading, .bottom]`
            )
        } else if (safeArea === 'horizontal') {
            console.log('safeArea is horizontal')
            content = content.replace(/edges: \[\]/, `edges: [.top, .bottom]`)
        } else if (safeArea === 'vertical') {
            console.log('safeArea is vertical')
            content = content.replace(
                /edges: \[\]/,
                `edges: [.leading, .trailing]`
            )
        }
        await fs.writeFile(contentViewPath, content)
        console.log(`✅ Updated safeArea to: ${safeArea}`)
    } catch (error) {
        console.error('❌ Error updating safeArea:', error)
    }
}

// set github env
const setGithubEnv = (name, version, pubBody, isHtml) => {
    console.log('setGithubEnv......')
    const envPath = process.env.GITHUB_ENV
    if (!envPath) {
        console.error('GITHUB_ENV is not defined')
        return
    }
    try {
        const entries = {
            NAME: name || 'app',
            VERSION: version || '1.0.0',
            ISHTML: isHtml ? 'true' : 'false',
        }
        for (const [key, value] of Object.entries(entries)) {
            if (value !== undefined) {
                fs.appendFileSync(envPath, `${key}=${String(value)}\n`)
            }
        }
        // 多行内容必须用 heredoc 写法，否则换行/引号会让 GITHUB_ENV 解析失败
        const safeBody = String(pubBody || '').replace(/\r/g, '')
        fs.appendFileSync(envPath, `PUBBODY<<__PP_EOF__\n${safeBody}\n__PP_EOF__\n`)
        // 同时把发布说明写到仓库根，供 workflow 的 body_path 读取
        fs.writeFileSync(path.join(__dirname, '../public-body.md'), String(pubBody || ''))
        console.log('✅ Environment variables written to GITHUB_ENV')
        console.log(fs.readFileSync(envPath, 'utf-8'))
    } catch (err) {
        console.error('❌ Failed to parse config or write to GITHUB_ENV:', err)
    }
    console.log('setGithubEnv success')
}

// update pppwd.html
const updatePPPwdHtml = (
    startMethod,
    startPwd,
    pwdTitle,
    pwdBtn,
    pwdPlace,
    pwdTip,
    pwdError,
    pwdStyle,
    pwdTheme,
    webUrl,
    isHtml
) => {
    console.log('updatePPPwdHtml......')
    const indexHtmlPath = path.join(__dirname, './www/pppwd.html')
    const indexHtml = fs.readFileSync(indexHtmlPath, 'utf-8')
    const targetUrl = isHtml ? './index.html' : webUrl
    if (!indexHtml.includes('https://pakeplus.com/')) {
        console.warn('⚠ pppwd.html 里没找到 https://pakeplus.com/ 占位符，密码锁页面可能指向默认地址')
    }
    const newIndexHtml = indexHtml
        .replaceAll('startMethod', startMethod)
        .replaceAll('startPwd', startPwd || '123456')
        .replaceAll('pwdTitle', pwdTitle || '请输入密码')
        .replaceAll('pwdBtn', pwdBtn || '验证')
        .replaceAll('pwdPlace', pwdPlace || '')
        .replaceAll('pwdTip', pwdTip || '')
        .replaceAll('pwdError', pwdError || '密码错误')
        .replaceAll('pwdStyle', pwdStyle || 'flat')
        .replaceAll('pwdTheme', pwdTheme || 'dark')
        .replaceAll('https://pakeplus.com/', targetUrl)
    fs.writeFileSync(indexHtmlPath, newIndexHtml)
    console.log('updatePPPwdHtml success')
}

// update ios applicationId
const updateProject = async (newBundleId, showName, direction = 'default') => {
    // Write back only if changes were made
    const pbxprojPath = path.join(
        __dirname,
        '../PakePlus.xcodeproj/project.pbxproj'
    )
    try {
        console.log(`Updating Bundle ID to ${newBundleId}...`)
        let content = fs.readFileSync(pbxprojPath, 'utf8')
        // update bundleId
        content = content.replaceAll(
            /PRODUCT_BUNDLE_IDENTIFIER = (.*?);/g,
            `PRODUCT_BUNDLE_IDENTIFIER = ${newBundleId};`
        )
        // clear project.pbxproj DisplayName
        console.log(`Updating Display Name to ${showName}...`)
        content = content.replaceAll(
            /INFOPLIST_KEY_CFBundleDisplayName = (.*?);/g,
            ''
        )
        // content = content.replaceAll(
        //     /INFOPLIST_KEY_CFBundleDisplayName = (.*?);/g,
        //     `INFOPLIST_KEY_CFBundleDisplayName = ${showName};`
        // )
        // update direction
        if (direction === 'default') {
            content = content.replaceAll(
                /INFOPLIST_KEY_UISupportedInterfaceOrientations = (.*?);/g,
                `INFOPLIST_KEY_UISupportedInterfaceOrientations = "UIInterfaceOrientationLandscapeLeft UIInterfaceOrientationLandscapeRight UIInterfaceOrientationPortrait";`
            )
        } else if (direction === 'vertical') {
            content = content.replaceAll(
                /INFOPLIST_KEY_UISupportedInterfaceOrientations = (.*?);/g,
                `INFOPLIST_KEY_UISupportedInterfaceOrientations = "UIInterfaceOrientationPortrait";`
            )
        } else if (direction === 'horizontal') {
            content = content.replaceAll(
                /INFOPLIST_KEY_UISupportedInterfaceOrientations = (.*?);/g,
                `INFOPLIST_KEY_UISupportedInterfaceOrientations = "UIInterfaceOrientationLandscapeLeft UIInterfaceOrientationLandscapeRight";`
            )
        } else {
            console.log('❌ Invalid direction:', direction)
        }
        // update
        fs.writeFileSync(pbxprojPath, content)
        console.log(`✅ Updated project success`)
    } catch (error) {
        console.error('Error updating Bundle ID:', error)
    }
}

// parse Info.plist and update Info.plist
const updateInfoPlist = async (
    showName,
    debug,
    webUrl,
    isHtml,
    safeArea,
    userAgent,
    launchImage,
    screenOn,
    startMethod,
    perms
) => {
    const infoPlistPath = path.join(__dirname, '../PakePlus/Info.plist')
    const infoPlist = fs.readFileSync(infoPlistPath, 'utf8')
    const infoPlistData = plist.parse(infoPlist)
    // update showName
    infoPlistData.CFBundleDisplayName = showName
    // is html
    if (startMethod === 'password' || startMethod === 'oncePwd') {
        infoPlistData.WEBURL = 'https://www.password.com/'
        fs.copySync(
            path.join(__dirname, './www'),
            path.join(__dirname, '../PakePlus')
        )
        console.log(`📦 HTML copied to PakePlus`)
    } else if (isHtml) {
        infoPlistData.WEBURL = 'https://www.pakeplus.com/'
        fs.copySync(
            path.join(__dirname, './www'),
            path.join(__dirname, '../PakePlus')
        )
        console.log(`📦 HTML copied to PakePlus`)
    } else {
        infoPlistData.WEBURL = webUrl
        // remove index.html
        const indexHtmlPath2 = path.join(__dirname, '../PakePlus/index.html')
        if (fs.existsSync(indexHtmlPath2)) fs.unlinkSync(indexHtmlPath2)
    }
    // update debug
    if (debug) {
        infoPlistData.DEBUG = debug
    } else {
        // remove vConsole.js
        const vConsolePath = path.join(__dirname, '../PakePlus/vConsole.js')
        if (fs.existsSync(vConsolePath)) fs.unlinkSync(vConsolePath)
    }
    // update userAgent
    if (userAgent) {
        infoPlistData.USERAGENT = userAgent
    } else {
        infoPlistData.USERAGENT = ''
    }
    // update fullScreen
    if (safeArea === 'fullscreen') {
        infoPlistData.FULLSCREEN = true
    } else {
        infoPlistData.FULLSCREEN = false
    }
    // update launchImage
    if (launchImage) {
        infoPlistData.LAUNCHIMAGE = true
        console.log('config LaunchScreen...')
        // copy launchImage to LaunchScreen.imageset
        const launchPath = path.join(__dirname, '../launch.jpg')
        const launchImagePath = path.join(
            __dirname,
            '../PakePlus/Assets.xcassets/LaunchScreen.imageset/launch.jpg'
        )
        fs.copyFileSync(launchPath, launchImagePath)
        console.log('✅ Copied launchImage to LaunchScreen.imageset')
    } else {
        infoPlistData.LAUNCHIMAGE = false
        // delete LaunchScreen.imageset
        fs.rmSync(
            path.join(
                __dirname,
                '../PakePlus/Assets.xcassets/LaunchScreen.imageset'
            ),
            { recursive: true, force: true }
        )
        console.log('remove LaunchScreen...')
    }
    // update screenOn
    if (screenOn) {
        infoPlistData.SCREENON = true
    } else {
        infoPlistData.SCREENON = false
    }
    // 按权限开关增删用途描述 / 后台模式
    if (perms) applyPlistPermissions(infoPlistData, perms)
    // 禁用缓存：写入 Info.plist，原生 WKWebView 读取后使用非持久化数据存储
    infoPlistData.DISABLECACHE = !!(perms && perms.disableCache)
    // log
    console.log('new infoPlist: ', infoPlistData)
    fs.writeFileSync(infoPlistPath, plist.build(infoPlistData))
}

// 把图标规范成 1024×1024 正方形（白底居中），避免非正方形 / 非 PNG 导致 Xcode 图标集为空
const normalizeIcon = async () => {
    const iconPath = path.join(__dirname, '../app-icon.png')
    try {
        if (!fs.existsSync(iconPath)) return
        const S = 1024
        const meta = await sharp(iconPath).metadata()
        const scale = Math.min(S / (meta.width || S), S / (meta.height || S))
        const w = Math.max(1, Math.round((meta.width || S) * scale))
        const h = Math.max(1, Math.round((meta.height || S) * scale))
        const tmp = iconPath + '.tmp.png'
        await sharp(iconPath)
            .resize(w, h, { fit: 'fill' })
            .extend({
                top: Math.round((S - h) / 2), bottom: Math.round((S - h) / 2),
                left: Math.round((S - w) / 2), right: Math.round((S - w) / 2),
                background: { r: 255, g: 255, b: 255, alpha: 1 }
            })
            .png()
            .toFile(tmp)
        fs.moveSync(tmp, iconPath, { overwrite: true })
        console.log('✅ 图标已规范为 1024×1024 正方形 PNG')
    } catch (e) {
        console.error('⚠️ 图标规范化跳过：', e.message)
    }
}

const main = async () => {
    await normalizeIcon()
    const {
        webview,
        launchImage,
        screenOn,
        direction,
        startMethod,
        startPwd,
        pwdTitle,
        pwdBtn,
        pwdPlace,
        pwdTip,
        pwdError,
        pwdStyle,
        pwdTheme,
    } = ppconfig.phone

    const {
        name,
        showName,
        version,
        webUrl,
        id,
        pubBody,
        debug,
        safeArea,
        isHtml,
        permissions: sectionPerm,
    } = ppconfig.ios

    const perms = resolvePerms(sectionPerm, ppconfig.phone)
    console.log('✅ Resolved permissions:', JSON.stringify(perms))

    // Update app name if provided
    // await updateAppName(showName)

    // Update web URL if provided
    await updateContentView(safeArea)

    // update pppwd.html
    updatePPPwdHtml(
        startMethod,
        startPwd,
        pwdTitle,
        pwdBtn,
        pwdPlace,
        pwdTip,
        pwdError,
        pwdStyle,
        pwdTheme,
        webUrl,
        isHtml
    )

    // update ios applicationId
    await updateProject(id, showName, direction)

    // set github env
    setGithubEnv(name, version, pubBody, isHtml)

    // parse Info.plist and update baseUrl
    const userAgent = webview.userAgent
    // update Info.plist
    await updateInfoPlist(
        showName,
        debug,
        webUrl,
        isHtml,
        safeArea,
        userAgent,
        launchImage,
        screenOn,
        startMethod,
        perms
    )
    // success
    console.log('✅ Worker Success')
}

// run
;(async () => {
    try {
        console.log('🚀 worker start')
        await main()
        console.log('🚀 worker end')
    } catch (error) {
        console.error('❌ Worker Error:', error)
        process.exitCode = 1
    }
})()
