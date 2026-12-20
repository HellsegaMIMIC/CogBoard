# 算术张量几何原件、版本和复核

**OpenAI. _Arithmetic tensor geometry_. OpenAI Math Release，预印本，2026。** 文稿日期 2026-12-09，版本目录日期 2026-12-11。本课程于 2026-12-17 对照 [固定提交的原件目录](https://github.com/openai/math/tree/d8a83e95f2784780115951f4e26343f0de305676/preprints/Arithmetic-tensor-geometry-December-11-2026) 核对。固定提交为 `d8a83e95f2784780115951f4e26343f0de305676`，不用可能继续更新的 main 作为本包的定位依据。

- [全文结构图](map.html)可直接双击打开，也可从课程总板的「论文导读」进入。上半部画出主线逻辑；下半部按四部分列各节，点击标题展开内容，点击页码回到原文。它是纸面导读的补充；改动条件和观察推理缺口请用白板的 T9。编辑版源文件为 [build-map.py](build-map.py)、[map.css](map.css) 及项目根目录 PAPER-SOURCES.md；从根目录运行 `python paper/build-map.py`，将同步生成本地和应用内两份结构图。
- [原版 PDF](paper.pdf) 共 104 页，页码从题名所在页算作第 1 页。阅读重点：第 2–3 页是定理与推论，第 6–7 页是切分秩，第 33 页是迹用估计，第 74 页是平面定理证明，第 79 页是应用。浏览器若不支持内嵌阅读、忽略页锚或默认下载，请直接用本地阅读器打开这个文件，按上述页码跳转。
- [原版 TeX](build/main.tex) 含原文的参考文献。L234 是第 234 行，不是 PDF 页码。用文本编辑器按行定位。同一行可能有两个标签，按标签名核对。
- [定位表](paper-map.tsv) 是委托包内的版本，非作者编制；共 46 条，对应 43 个不同的 TeX 行号。对应的[中文研读地图](../PAPER-SOURCES.md)是课程编写者对原文的解读，含独立验算，不是作者的译本或认证。对数学细节有疑问，以该版本的原文和证明为准。
- [原版说明页](README.md) 含参考文献格式和可选编译方法。该文件保留了上游仓库的相对路径，指向其他预印本和总目录的链接不属于本地附件，请在[固定版本的在线说明页](https://github.com/openai/math/blob/d8a83e95f2784780115951f4e26343f0de305676/preprints/Arithmetic-tensor-geometry-December-11-2026/README.md)使用。读课不必另行编译 TeX，如需编译请另存副本，不覆盖本包 PDF。

## 授权和文件边界

随附 PDF、TeX、原版说明页及 [Apache License 2.0 全文](LICENSE)，均逐字节保留上游版本。许可来自[同一提交的仓库根目录](https://github.com/openai/math/blob/d8a83e95f2784780115951f4e26343f0de305676/LICENSE)，见第 1、2、4 条关于文档、复制和再分发的规定；查阅原件、仓库说明及相关目录未见覆盖这些文件的相反条款或独立 NOTICE 文件。上述标注只涉及这些原件，不替 MathBoard、用户资料、第三方依赖或参考文献中的其他作品指定授权。课件是独立教学材料，不代表原作者审阅、背书或独立证明成立。

## 离线复验

从交付包根目录运行以下命令。默认校验仅依赖 Python 3 标准库，不联网、不需要模型。校验失败会以非零状态退出，输出为 JSON。

```text
python paper/verify.py
python paper/verify.py --pdf
node paper/verify-routing.mjs
node paper/verify-routing.mjs --browser
```

1. 第一条复算四个原件的 SHA-256 和 Git blob ID、委托定位表的 SHA-256、每一行对应的标题或标签，核对应用内导读与 Markdown、两份结构图是否同步。再独立计算第 7–12 课的部分算例，包括两个不同的下界何时仍可使用。分解和格点使用有理数，开根及对数为双精度近似。输出中的 null 表示不满足该估计条件，不是数值 0。
2. 第二条还需要 Poppler 的 `pdftotext`，增加总页数及 15 个阅读入口、17 节及 2 个附录与 PDF 实际标题的比对。此次用 Python 3.12.16、Poppler 25.03.0，见[结果](../evidenceATG/paper-verification.json)。
3. 第三、四条使用已安装依赖的应用，在本机临时端口启动隔离服务。核实 PDF、HTML 与 JSON 返回类型、字节一致性及两个未开放路径返回 404。第四条还需可用的 Playwright Chromium，或用环境变量 CHROMIUM_PATH 指定浏览器。本轮通过「课程 → 总板 → 论文导读 → 全文结构图」实际往返，用鼠标和键盘展开、收起章节，检查 1366、1920、768 与 390 四种窗口宽度。加 `--capture` 可重新生成[1366×768 截图](../evidenceATG/paper-map.png)。本次 Linux 的 Chromium Headless Shell 151 直接下载 PDF，实测下载文件与原件相同；**未实测 Windows 图形浏览器能否自动跳到第 74 页**。见[本地服务及下载结果](../evidenceATG/paper-routing.json)。
4. 上述复验检查版本、引用位置与部分独立算例，不运行白板全部功能，不以有限数值验证渐近结论，也不认证外部论文的证明。课程实操、独立基准和历史功能回归另见项目验收记录。

便于核对原始交接包：

|原件|SHA-256|
|---|---|
|build/main.tex|e2535996d9b9d318fd527f56fff8e0480a20027220c37a196bc02f98a44dee23|
|paper.pdf|532b755b3da3966c6bcca40d8fc0ecbace19c87170c0ee0eb41456185f763a68|
|README.md|3e95fb82f437723125e893378b173de171e08437e52f779b3a8f3687b114848f|
|LICENSE|c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4|
