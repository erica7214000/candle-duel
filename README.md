# 与小机的 K 线茶话会

用历史日 K 线练习判断与模拟交易。支持自己玩、与小机同步或独立对局、围观小机练习，以及标记、留言、回看和结算。所有交易均为游戏中的模拟操作。

## 构建与测试

当前源码使用 Node.js 24，无 npm 依赖。在项目根目录运行：

```sh
node build.mjs
node --test tests/*.test.mjs
```

构建生成 `dist/server/index.js`，其中包含前端、Worker 服务端、静态素材和历史行情。数据库的顺序迁移位于 `drizzle/`。

当前版本在 Sites 环境运行，使用 Worker 的 `fetch` 接口、D1 数据库及平台认证身份头 `oai-authenticated-user-id`。单独运行构建产物不会启动普通 Linux HTTP 服务。从普通服务器部署时，需要提供可信的身份验证、兼容 D1 接口的持久化数据库和 HTTP 入口；这些适配尚未包含在此版本中。

## 源码布局

- `index.html`：游戏界面及交互。
- `worker.js`：对局、记录、标记、留言和 MCP 工具。
- `round-review.js`：结算判断，前端与服务端共用。
- `settlement-art.json`、`settlement-copy.json`、`art/tiles/`：当前结算素材和评语。
- `page-source.mjs`、`build.mjs`：页面模板和打包。
- `data/`、`import-ashare.py`：历史行情和导入脚本。
- `tests/`：自动验证；其中的固定局面仅用于测试，不进入生产包。

## 行情和字体来源

- A 股： [joshuaxql/qlib_data（ee0fa6b 快照）](https://huggingface.co/datasets/joshuaxql/qlib_data/tree/ee0fa6b)，来自 Tushare（数据集页面标注 MIT）。`python import-ashare.py /path/to/cn_data.zip` 可从指定快照重建扩展股票池。公开快照中的 `data/stock-series/` 是可直接阅读的日线数据，构建时自动压缩；如果运行导入脚本，则构建优先使用新生成的 `data/expanded-stocks.json`。本公开快照优先使用有明确公开许可的行情来源，未附带原私人站点的腾讯证券 CSV 行情。
- ETF：[YuxuanXiu/China-ETF-LOF-Daily-Market-Data](https://github.com/YuxuanXiu/China-ETF-LOF-Daily-Market-Data)，2025-11-17 快照，CC BY 4.0。项目选取部分证券和行情窗口，并在构建时解析为数组。
- 字体：KNMaiyuan，SIL Open Font License 1.1，许可文本见 `fonts/KNMaiyuan-OFL.txt`。

第三方数据与字体的许可独立于本项目代码；发布或再分发时应保留来源和适用许可。

原私人站点的绑定配置、运行数据库和个人存档均未收录。当前公开的是源码快照，普通 Linux 的独立运行适配尚未完成。
