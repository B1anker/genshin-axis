# 宣传短片

生成 26 秒竖屏短片（1080×1920，60 帧，带配乐），有中文和英文两版。画面在 Canvas 上逐帧绘制，其中搜索动画和时间轴两段是真实页面的录屏。

## 运行

先在仓库根目录运行 `bun install --frozen-lockfile` 和 `bun run setup`，另外需要：

- FFmpeg（带 libx264）
- Python 3 和 NumPy，用来合成配乐
- 全局安装的 Playwright 和 Chromium。仓库依赖里没有 Playwright，可以运行 `npm install -g playwright && npx playwright install chromium`，再把 `NODE_PATH` 设为 `npm root -g` 的输出

```sh
bun install --cwd scripts/promo --frozen-lockfile   # 短片用的中文、韩文和 Inter 字体
bun scripts/promo/capture.ts                        # 跑模拟、录页面，引擎或界面更新后重跑
bun scripts/promo/render.ts                         # 合成配乐并输出两版视频
```

成片在 `.engine/promo/genshin-axis-promo-<语言>.mp4`，不提交进仓库。只改画面或文案时不用重录，用 `bun scripts/promo/render.ts --lang zh --still 7,21` 可以先看第 7 秒和第 21 秒的单帧。

## 数字从哪来

- 两套手法的 DPS、出手时间和每一击来自当前引擎对示例「奥黛塔星扩散」的搜索。第一套是常规手法里最高的一套，第二套是搜索选出的手法。
- 实机对照来自 [audit.json](../../examples/validation/audit.json)，是一段 119.76 秒的打桩录像，模拟沿用录像的暴击结果。
- 数字随引擎更新自动变化。如果第二套不到第一套的两倍，`capture.ts` 会报错，因为标题写着「伤害翻倍」。

## 文件

| 文件 | 内容 |
|---|---|
| `data.ts` | 从引擎和归档录像取数，写入 `data.json` |
| `capture.ts` | 用可控时钟录制计算器页面 |
| `soundtrack.py` | 合成配乐，录像里的大伤害会变成音符 |
| `render.ts` | 逐帧出图并编码 |
| `film/copy.ts` | 两种语言的文案 |
| `film/party.ts`、`app.ts`、`proof.ts`、`end.ts` | 各段画面 |

角色和图标素材的权利归相应权利人，片尾注明了本工具为非官方项目。
