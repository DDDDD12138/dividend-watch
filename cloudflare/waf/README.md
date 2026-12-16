# Cloudflare WAF 规则

两份文件保存 Cloudflare 自定义规则的表达式，动作均为 `Block`。在 `divwatch.top` 的 Cloudflare 控制台中手动同步。部署 Worker 不会修改 WAF，EdgeOne 也不读取这些文件。

| 控制台规则名称                  | 文件                                                           | 作用                                                     |
| ------------------------------- | -------------------------------------------------------------- | -------------------------------------------------------- |
| 拦截应用路径扫描与非法 API 请求 | [block-path-and-api-probes.txt](block-path-and-api-probes.txt) | 拦截应用路径、敏感目录和未注册的 API 路径探测。          |
| 拦截敏感文件扫描                | [block-file-probes.txt](block-file-probes.txt)                 | 拦截隐藏文件、私钥、脚本、配置、数据库和备份文件等探测。 |

两条规则按请求路径匹配，适用于该区域所有经 Cloudflare 代理的主机。查询参数由 Worker 校验。

`wildcard` 不区分大小写。`*.json*` 会匹配 `/.well-known/` 下的 JSON 文件，`*/config.js` 和 `*/env.js` 会匹配任意目录中的同名文件。

## 生成控制台使用的单行表达式

只维护本目录下的两份多行 `.txt` 源文件。在项目根目录执行以下命令。

```bash
pnpm waf:compress
```

命令先执行 `pnpm waf:check`，通过后将两条规则分别写到 `cloudflare/waf/dist/` 下的同名文件，并显示压缩前后的字符数。复制需要更新的单行表达式到对应的控制台规则。生成目录已由 Git 忽略。检查失败时不会更新文件，请勿复制上次的输出。

压缩器保留引号内的内容和集合成员之间的空格，去掉多余空白，并把 `and`、`or`、`not` 换成 [Cloudflare 支持的逻辑运算符](https://developers.cloudflare.com/ruleset-engine/rules-language/operators/#logical-operators) `&&`、`||`、`!`。源文件可用缩进和空行分组。现有检查仅覆盖这两条规则使用的语法，使用普通双引号字符串，不支持注释和原始字符串。

## API 路径白名单

[路径规则](block-path-and-api-probes.txt) 末尾的 API 条件与 [Hono 路由](../../worker/app.ts) 对应。两个集合均不包含查询串。

- 固定路径在 `http.request.uri.path in` 集合中完整列出，例如 `"/api/health"`。
- 公司接口使用 `/api/companies/` 前缀和六位数字代码。完整后缀（如 `"/profile"`）必须从字节位置 21 开始。[`trim`](https://developers.cloudflare.com/ruleset-engine/rules-language/functions/#trim) 从位置 15 至 20 的六个字节两端去掉 ASCII 数字，结果为空才通过。固定前缀和后缀位置共同限定代码长度。

## 检查范围

`pnpm waf:check` 离线读取 Hono 实际注册的路径，忽略通用中间件，按路径去重，不区分请求方法。它双向比对路径集合，核对路径范围和数字校验结构，并检查每条表达式压缩后是否超过 4,096 字符。

测试还会用示例股票代码 `000001`、页面路由、`public/` 目录中的资源和示例 JS、CSS 路径检查误拦。

`pnpm check` 和 `pnpm deploy:cloudflare`（含 `--dry-run`）都会执行检查。检查只支持本项目使用的表达式结构，无法核对控制台当前内容、规则顺序、启用状态或实际动作。直接执行 `wrangler deploy` 会跳过此检查。
