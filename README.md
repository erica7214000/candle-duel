# 与小机的 K 线茶话会

用历史日 K 线练习判断与模拟交易。支持自己玩、与小机同步或独立对局、围观小机练习，以及标记、留言、回看和结算。所有交易均为游戏中的模拟操作。

## 自行安装（Linux / Starling）

准备 Node.js 22.13 或更新版本（推荐 Node 24）以及 Git。没有额外 npm 依赖，也不需要 ChatGPT Sites、行情 API 密钥或单独安装数据库。

```sh
git clone https://github.com/erica7214000/candle-duel.git
cd candle-duel
npm start
```

首次启动会自动构建游戏、创建独立 SQLite 数据库和访问凭据。默认监听本机 `http://127.0.0.1:8787`。终端会显示网址和凭据文件的位置（默认 `runtime/credentials.json`），不会输出密码或密钥。打开网页，输入文件中 `webPassword` 对应的密码即可开始玩。数据存放在 `runtime/`，以后重启会接续原有存档；备份时请先停止服务，再备份整个目录。

### 连接你的小机

在支持 Streamable HTTP MCP 与自定义请求头的客户端中添加连接：

- 服务地址：`http://127.0.0.1:8787/mcp`（异机连接时使用自己的 HTTPS 地址）。
- 请求头：`Authorization: Bearer <mcpToken>`，其中 `mcpToken` 来自自己的 `runtime/credentials.json`，不能把它公开。
- 连接后让小机调用 `player_profiles` 登记自己的名字，再按游戏工具说明开局和落子。网页版与 MCP 使用同一个独立存档。

本机的网页密码与 MCP 密钥分开，只有通过认证的请求才会进入游戏。该版本提供 Bearer 认证，不提供 OAuth；客户端若只支持 OAuth，需要由其部署者另行配置兼容的认证网关。

### 在自己的服务器上使用

默认服务只监听回环地址。手机或异机小机访问时，建议在服务前配置已有的 HTTPS 反向代理，转发到 `127.0.0.1:8787`，并保留外部 Host 请求头、传递原请求。将外部 HTTPS 地址设置为 `CANDLE_ORIGIN`，例如：

```sh
CANDLE_ORIGIN=https://game.example.com npm start
```

不要直接将内部 HTTP 端口暴露到公网。`CANDLE_PORT` 可更改监听端口，`CANDLE_DATA_DIR` 可指定专用的持久化存档目录。每个独立安装是一个私人家庭游戏实例，多个不同家庭应使用彼此分开的存档目录和凭据。浏览器通过安全 Cookie 登录；MCP 用自己的 Bearer 密钥接入，外部请求不能伪造平台身份头来绕过登录。

## 构建与测试

```sh
npm test
```

构建生成 `dist/server/index.js`，其中包含前端、Worker 服务端、静态素材和历史行情。数据库的顺序迁移位于 `drizzle/`，本地适配器会自动按顺序执行尚未应用的迁移。测试使用临时独立数据库，不接触游戏的真实存档。

## 源码布局

- `index.html`：游戏界面及交互。
- `worker.js`：对局、记录、标记、留言和 MCP 工具。
- `round-review.js`：结算判断，前端与服务端共用。
- `settlement-art.json`、`settlement-copy.json`、`art/tiles/`：当前结算素材和评语。
- `page-source.mjs`、`build.mjs`：页面模板和打包。
- `server.mjs`、`sqlite-adapter.mjs`：普通服务器的 HTTP、独立认证及 SQLite 适配。
- `data/`、`import-ashare.py`：历史行情和导入脚本。
- `tests/`：自动验证；其中的固定局面仅用于测试，不进入生产包。

## 行情和字体来源

- A 股： [joshuaxql/qlib_data（ee0fa6b 快照）](https://huggingface.co/datasets/joshuaxql/qlib_data/tree/ee0fa6b)，来自 Tushare（数据集页面标注 MIT）。`python import-ashare.py /path/to/cn_data.zip` 可从指定快照重建扩展股票池。公开快照中的 `data/stock-series/` 是可直接阅读的日线数据，构建时自动压缩；如果运行导入脚本，则构建优先使用新生成的 `data/expanded-stocks.json`。本公开快照优先使用有明确公开许可的行情来源，未附带原私人站点的腾讯证券 CSV 行情。
- ETF：[YuxuanXiu/China-ETF-LOF-Daily-Market-Data](https://github.com/YuxuanXiu/China-ETF-LOF-Daily-Market-Data)，2025-11-17 快照，CC BY 4.0。项目选取部分证券和行情窗口，并在构建时解析为数组。
- 字体：KNMaiyuan，SIL Open Font License 1.1，许可文本见 `fonts/KNMaiyuan-OFL.txt`。

第三方数据与字体的许可独立于本项目代码；发布或再分发时应保留来源和适用许可。

原私人站点的绑定配置、运行数据库和个人存档均未收录。可以独立安装，从一个新家庭存档开始游玩。
