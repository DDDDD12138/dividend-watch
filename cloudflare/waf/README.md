# Cloudflare WAF 规则维护

两份文件保存 Cloudflare 自定义规则的表达式，动作均为 `Block`。在 `divwatch.top` 的 Cloudflare 控制台中手动同步。部署 Worker 不会修改 WAF，EdgeOne 也不读取这些文件。

| 文件                                                       | 作用                                                                                                        |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| [block-invalid-api-paths.txt](block-invalid-api-paths.txt) | 对应 `Block Invalid API Paths`，仅在主站的 `/api` 和 `/api/` 下拦截未列出的路径。查询参数仍由 Worker 校验。 |
| [block-common-scanners.txt](block-common-scanners.txt)     | 通用扫描拦截表达式，按路径匹配。该表达式本身没有主机名限制。                                                |

## 生成控制台使用的单行表达式

只维护本目录下的两份多行 `.txt` 源文件。在项目根目录执行以下命令。

```bash
pnpm waf:compress
```

命令先执行 `pnpm waf:check`，通过后将两条规则分别写到 `cloudflare/waf/dist/` 下的同名文件，并显示压缩前后的字符数。复制需要更新的单行表达式到对应的控制台规则。生成目录已由 Git 忽略。检查失败时不会更新文件，请勿复制上次的输出。

压缩器保留引号内的内容和集合成员之间的空格，去掉多余空白，并把 `and`、`or`、`not` 换成 [Cloudflare 支持的逻辑运算符](https://developers.cloudflare.com/ruleset-engine/rules-language/operators/#logical-operators) `&&`、`||`、`!`。源文件可用缩进和空行分组。现有检查仅覆盖这两条规则使用的语法，使用普通双引号字符串，不支持注释和原始字符串。

## 修改 API 路由

1. 修改 [Hono 路由](../../worker/app.ts) 和 [API 文档](../../docs/api.md)，运行 `pnpm waf:check` 查看哪些路径缺失或多余。
2. 更新 `block-invalid-api-paths.txt`。固定路径写入第一个集合，例如 `"/api/health"`。形如 `/api/companies/:code/profile` 的路径只将 `"/profile"` 写入第二个集合。不要把查询串或 `:code` 写入集合。
3. 运行 `pnpm check` 和 `pnpm test`，将规则源文件与路由变更一起提交。其他动态路径格式需要同步修改表达式和[检查逻辑](../../tests/cloudflare-waf.test.ts)。
4. 运行 `pnpm waf:compress`。上线时先在控制台放行新增路径，再部署 Worker。删除路径时先停止旧接口，再收紧规则。改名时在切换期间同时保留新旧路径，确认旧客户端不再依赖旧路径后再移除。
5. 在主站验证新接口的预期响应，并确认未注册的测试路径仍返回 403。若出现意外拦截，用响应中的 `CF-Ray` 核对安全事件和规则。回滚时也要核对目标版本的路径集合。

公司路径前缀 `/api/companies/` 占 15 个字节。表达式逐位检查位置 15 到 20 的六个数字，从位置 21 开始匹配完整后缀。增加同类接口只需改后缀集合。

## 检查范围

`pnpm waf:check` 离线读取 Hono 实际注册的路径，忽略通用中间件，按路径去重，不区分请求方法。它双向比对路径集合，核对域名、路径范围和数字校验结构，检查两条表达式压缩后是否超过 4,096 字符，并用示例股票代码 `000001` 检查通用规则是否误拦 API。

`pnpm check` 和 `pnpm deploy:cloudflare`（含 `--dry-run`）都会执行检查。检查只支持本项目使用的表达式结构，无法核对控制台当前内容、规则顺序、启用状态或实际动作。直接执行 `wrangler deploy` 会跳过此检查。
