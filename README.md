# YakiQuiz — 全离线日语学习终端（Android、iOS & macOS）

> 一款 **零联网依赖、零广告、完全开源** 的 N5→N1 系统化日语学习应用，Android、iOS 与 macOS 共用同一套学习内容与数据。

## 直接下载安装

前往本仓库的 **[Releases 页面](https://github.com/Rensama808/YakiQuiz-Mobile/releases)** 直接下载成品安装包：
- **Android**：`YakiQuiz-Android-3.0.8.apk`（已签名，Android 8.0–17 / `arm64-v8a`，采用官方 `voicevox_onnxruntime 1.17.3`：既支持 VOICEVOX `vv-bin` 的 `.vvm` 声库格式，又完全不含 KleidiAI/SME2 指令，避免 Android 17 / 骁龙 8 Elite Gen 2（Snapdragon 8 Elite Gen 2）上的 `SIGILL` 崩溃，下载即可安装）
- **iOS**：`YakiQuiz-iOS-3.0.8.ipa`（未签名包，Xcode 26 + iOS 26 SDK 编译，原生满屏适配含 iPhone Air 在内的所有机型；可用 AltStore / SideStore / Sideloadly / 巨魔自签安装）

---

## 核心功能亮点

- **全离线神经日语女声朗读（VOICEVOX 四国めたん）**
  - 内置 **VOICEVOX Core 0.17.1 + VOICEVOX 四国めたん（`0.vvm` ノーマル style 2）+ OpenJTalk**，断网也能以自然日语高低音调朗读每一个单词、例句、五十音与语法题。
  - **104 个日本母语者假名录音**：清音・浊音・半浊音・拗音全部使用母语者 MP3 原声，假名发音更标准。
  - **自写词朗读实验室**：任意输入或手写日语词汇/句子，写什么读什么，支持 0.72× 慢速、循环 3 次、影子跟读与动词变形还原查词。
- **系统化 N5 → N1 离线语料库**
  - **8,564 词五十音分类词典**：按 `あ か さ た な は ま や ら わ` 十行自动归类分组，支持 N5–N1 分级检索与「**已学单词**」专区（自动汇总已认识、复习中与收藏词汇）。
  - **2,383 个常用汉字**：含音读、训读、笔画、可朗读组词与田字格描红手写板。
  - **30 节系统课（S0 零基础 → N1）**：六阶段路线，配套例句点读、本课词表与随堂练习。
  - **904 语法点 / 2,432 道刷题库**：支持选择、排序、星号三种 JLPT 题型，逐题附完整句点读与选项解析。
- **三轮主动强化遗忘复习（FSRS-lite）**
  - 告别无脑翻闪卡：每个词必须依次通过 **第 1 关听音选翻译（支持盲听）→ 第 2 关汉字选假名 / 假名选罗马音 → 第 3 关拼写输入（容错假名 / 汉字 / 罗马音）** 三轮穿插强化，才写入 FSRS 遗忘曲线。
- **克制耐看的工业终端交互**
  - 灵感源自鹰角网络（Hypergryph）极简设计语言，浅/深双主题自适应。
  - 一二三级清晰菜单架构、全应用统一历史返回栈（「从哪来回哪去」方向动效 + iPhone 边缘右滑返回）、每页仅首次触发的元素高亮引导。
  - 原创手绘 **矢量 `や` 图标** 与 **5 帧像素喇叭动画**（未播静止、播音时循环黄色像素声波、音停即止）。

---

## 目录结构

```text
YakiQuiz-Mobile/
├── android/                  # 安卓原生壳（Java + WebView + VOICEVOX JNI）与零 Gradle 构建脚本
├── ios/                      # iOS 与 macOS 原生壳（Swift + WKWebView + XcodeGen）
├── .github/workflows/        # GitHub Actions macos-26 自动编译未签名 iOS IPA 工作流
├── docs/                     # 矢量图标等设计素材
├── CREDITS.md                # 完整开源项目与语料许可鸣谢
└── LICENSE                   # MIT License
```

---

## 从源码自行编译

> 为保持仓库轻量，体积较大的第三方 VOICEVOX 模型（`0.vvm`）、OpenJTalk 词典与原生动态库未直接提交进 Git。

### 1. 编译 iOS 未签名 `.ipa`（推荐：Fork 后一键云端编译）
1. Fork 本仓库，进入 GitHub 仓库的 **Actions** 标签页；
2. 选择 **Build Unsigned iOS IPA (VOICEVOX 0.vvm)** → 点击 **Run workflow**；
3. 云端 `macos-26`（Xcode 26）会自动拉取 VOICEVOX Core 0.17.1、ONNX Runtime 1.17.3、VOICEVOX 四国めたん `0.vvm` 与 OpenJTalk 词典，约 2 分钟产出 `YakiQuiz-iOS-3.0.8-unsigned-ipa` 下载包。

### 2. 编译 Android `.apk`（Windows PowerShell，零 Gradle）
1. 准备 JDK 17 与 Android SDK Build-Tools 34 / Platform 34；
2. 下载 [VOICEVOX Core 0.17.1 Android (`arm64-v8a`)](https://github.com/VOICEVOX/voicevox_core/releases/tag/0.17.1)，并用 [VOICEVOX/onnxruntime-builder](https://github.com/VOICEVOX/onnxruntime-builder) 出品的官方 `voicevox_onnxruntime-android-arm64-1.17.3` 替换其中的 `libvoicevox_onnxruntime.so`（原因：该官方构建原生支持 VOICEVOX `vv-bin` 的 `.vvm` 声库格式，且编译时不含任何 KleidiAI/SME2 指令，可避免 Android 17 / 骁龙 8 Elite Gen 2 上的 `SIGILL` 崩溃）；再将 `0.vvm` 与 `open_jtalk_dic_utf_8-1.11` 放入 `android/app/jniLibs/arm64-v8a/`、`android/app/libs/` 与 `android/app/assets/tts/`；
3. 运行 `powershell -ExecutionPolicy Bypass -File android/build.ps1` 即可构建并签名。

### 3. 编译 macOS `.app`
macOS 13 或更新版本需要 Xcode 15+ 与 XcodeGen。桌面版使用系统已安装的日语语音，并将四个主要学习入口固定在左侧导航栏。

```sh
cd ios
mkdir -p Resources/tts
xcodegen generate
xcodebuild \
  -project YakiQuiz.xcodeproj \
  -scheme YakiQuizMac \
  -configuration Release \
  -sdk macosx \
  -derivedDataPath build \
  CODE_SIGNING_ALLOWED=NO \
  ARCHS="arm64 x86_64" \
  ONLY_ACTIVE_ARCH=NO \
  build
```

构建产物位于 `ios/build/Build/Products/Release/YakiQuiz.app`。如果系统没有日语语音，请先在 macOS 系统设置中添加日语语音。

---

## 制作工具与开源鸣谢

本项目全部代码以 **MIT 协议** 开源，使用 **Google Antigravity（Gemini）** 辅助开发与调试。完整第三方语料、语音引擎及原作鸣谢清单请查看 **[CREDITS.md](./CREDITS.md)**。
