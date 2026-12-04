# 更好的旋转 · Better Rotate

Adobe Illustrator 的旋转增强面板：**绕任意锚点旋转并复制**，参数一变就能在画布上直接看到结果。

> By Eutha & 大肥鱼施工队

![版本](https://img.shields.io/badge/version-1.0.13-blue)

---

## 它解决什么问题

Illustrator 自带的「旋转」只能围绕**变换面板里那九个参考点**转；想把一圈东西绕某个顶点摆开，只能靠计算器 + 手动移动。

这个面板把「旋转中心」变成画布上**可以点的一个点**：

- 点哪个锚点，就绕哪个点转（按住 `Alt` 点在空白处，可以取任意自由点）
- 副本数量、旋转角度、是否均匀分布，改一个数就**当场**在画布上重排
- 预览用的是**真副本**（放进 `BR 预览` 图层，该图层不参与打印和导出），所以渐变、描边、透明度、混合模式全是真的
- 点「应用」后副本与原件一起编组，`Ctrl+Z` 一步撤销

## 安装

### 方式一：双击安装（推荐）

1. 下载本仓库的 zip 或 Release 压缩包，解压
2. 双击 `install.bat`
3. 重启 Illustrator，菜单 **窗口 → 扩展功能 → 更好的旋转**

`install.bat` 做三件事：把插件拷到 `%APPDATA%\Adobe\CEP\extensions\com.eutha.rotate`，把 `PlayerDebugMode` 写进 `HKCU\Software\Adobe\CSXS.5` ~ `CSXS.20`，然后提示重启。**不需要管理员权限**，不需要签名。

### 方式二：手动

1. 把整个目录拷到 `C:\Users\<你>\AppData\Roaming\Adobe\CEP\extensions\com.eutha.rotate`
2. 在 PowerShell 里跑一次：

```powershell
5..20 | ForEach-Object {
  $p = "HKCU:\Software\Adobe\CSXS.$_"
  if (!(Test-Path $p)) { New-Item -Path $p -Force | Out-Null }
  Set-ItemProperty -Path $p -Name PlayerDebugMode -Value "1"
}
```

3. 重启 Illustrator

### 卸载

删掉 `%APPDATA%\Adobe\CEP\extensions\com.eutha.rotate` 目录即可。`PlayerDebugMode` 保留着不影响别的插件。

## 使用

1. 在画布上选好对象（支持多选、支持编组、支持文字）
2. 面板里点 **刷新选区** —— 上方出现预览，对象上的锚点变成小方块
3. 点一个锚点当旋转中心（吸附），或者按住 `Alt` 点空白处取自由点
4. 填 **角度**（正数 = 顺时针）和 **份数**（含原对象）
5. 勾上 **均匀分布** = 一圈摆满；想「摆一圈少一个」，就取消勾选再把份数减 1（角度值会保留）
6. 点 **应用** —— 副本和原件编组，`Ctrl+Z` 一步回退

### 参数说明

| 参数 | 含义 |
| --- | --- |
| 角度 | 相邻两份之间的夹角。正数顺时针，负数逆时针 |
| 份数 | 最终总数，**包含原对象**。填 6 = 原件 + 5 个副本 |
| 均匀分布 | 自动把角度设成 `360 ÷ 份数`，角度框变灰（份数仍可改） |
| 画布内实时预览 | 改参数时在画布上直接生成真副本；关掉则只在面板里预览 |

### 已知限制

- 旋转中心必须**在面板里点**，不能在画布上点：Illustrator 只允许 C++ 原生插件接管画布鼠标事件，脚本/CEP 面板做不到
- 预览副本放在 `BR 预览` 图层里。正常退出面板会清掉；如果 Illustrator 崩了，残留会在下次打开面板时被清理
- 文字、置入图、符号在预览里显示为**虚线轮廓**（它们的几何数据脚本取不到，逐个轮廓化代价太高）

## 更新机制

插件读仓库里的 `version.json` 比对版本，有新版时面板上会亮一个「更新」按钮，**点一下才会**下载、校验、安装（不会偷偷自动更新，因为插件要动你的文件）。

下载走双源：GitHub 优先，超时 3 秒切备用源（国内直连 GitHub 的 CDN 经常不通）。

## 开发

```bash
# 结构
BetterRotate/
├── CSXS/manifest.xml     # CEP 清单（扩展 ID、菜单名、面板尺寸）
├── index.html            # 面板结构
├── css/main.css          # 面板样式
├── js/main.js            # 面板逻辑（画布、交互、调宿主）
├── jsx/host.jsx          # ExtendScript 宿主（几何采集、生成副本、预览图层）
├── jsx/selftest.jsx      # 单独跑宿主脚本做体检
├── tests/panel-harness.js # 离线联调台：假 DOM + 假 CEP，26 项断言
└── tests/rotate-regression.jsx # 旋转数学回归（绕锚点旋转的顶点误差）

# 离线跑面板逻辑（不需要启动 Illustrator）
node tests/panel-harness.js

# 校验 jsx 语法（node --check 不认 .jsx 扩展名）
node -e "..." # 见 tools/ 里的 check-jsx 说明
```

**调试技巧**：宿主脚本 `host.jsx` 会在面板初始化时 `$.evalFile` 一次，改完必须关掉面板再打开（或重启 AI）。面板 `js/*.js` 改完同样要重开面板标签。

## 版本

- `0.13.0` 均匀分布灰显修正、输入不再同步阻塞、关闭面板时清理预览图层
- `0.12.0` 应用后副本与原件一起编组；预览副本自身编组，便于一次清理
- `0.11.0` 去掉中心坐标输入；签名移到预览右下角
- `0.10.0` 命名与版本号规则
- `0.9.0` 矢量预览（不再建临时文档）
- `0.8.0` 画布内实时预览（真副本预览图层）

## 许可

仅供个人与商业项目使用；代码可读、可改，但请勿以他人名义分发。
