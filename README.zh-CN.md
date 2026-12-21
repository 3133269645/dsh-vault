# dsh-vault

[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（`dsh`）的只写密钥保险库。在设置界面里存放 API Key 和凭证，Agent 在 bash 里通过环境变量使用，看不到密钥值，所有工具输出里的密钥值还会自动打码。

[English](README.md)

## 为什么

把密钥交给 Agent，通常要么贴进对话，要么写进工作区文件，两种都会把密钥留在会话记录里。dsh-vault 把密钥值留在本机，只给 Agent 一个变量名，并在 Agent 不小心打印时把工具输出里的值打码。

## 功能

- **只写不读。** 密钥以 `grant` 记录存在 `~/.dsh/.credentials.yaml`（权限 0600）。界面、HTTP 桥和 `vault_list` 工具都只返回元数据。
- **注入环境变量。** 名为 `<name>` 的密钥在 Agent 的 shell 里是 `$DSH_VAULT_<NAME>`。
- **配套 ID 值。** 很多凭证是一对 ID + 密钥（AccessKey ID、OAuth client id、用户名）。填写可选的「ID 值」，它会注入为 `$DSH_VAULT_<NAME>_ID` 并列在 `vault_list` 里；ID 不当作密钥处理。
- **输出打码。** 每个工具结果（文本块与 JSON 值）里的密钥值，按原文、base64、base64url、URL 编码、JSON 转义几种形式替换为 `[REDACTED:vault]`。
- **仅本机回环的 HTTP 桥。** `/api/dsh-vault/{list,set,delete}` 只接受 POST，要求 `x-dsh-vault: 1` 请求头（强制 CORS 预检），拒绝跨站请求和来源不匹配的调用，拒绝非回环客户端。
- **更新频率与调用量。** 列表默认按近 30 天的更新次数排名（更新越勤排越前，同频按最近更新），每项显示近 30 天更新次数和 Agent 调用次数；可按调用量或名称排序。更新记录和调用计数存在 `~/.dsh/dsh-vault-stats.json`（0600），只记名称和次数，不含密钥值。
- 界面：会话顶栏弹出面板 + 设置页；跟随 DSH 主题（明/暗）；中英文。

## 安装

```sh
dsh plugin add github:3133269645/dsh-vault
```

或者从源码安装：

```sh
git clone https://github.com/3133269645/dsh-vault
cd dsh-vault
dsh plugin --profile web add "$PWD"
```

需要 dsh >= 0.2.0-rc.1。插件以 bundle 形式安装（`dsh.bundle`），发布内容为 `lib/` 和 `cordis.patch.yml`。

## 用法

1. 打开会话顶栏的锁形按钮（或「插件 → dsh-vault」页面），点**新增密钥**。
2. 填写：
   - **名称**：小写短名，例如 `aliyun-oss`，对应 `$DSH_VAULT_ALIYUN_OSS`。
   - **ID 值**（可选）：例如 `LTAI5t...`、`client-id`、用户名，对应 `$DSH_VAULT_ALIYUN_OSS_ID`。
   - **密钥值**：6 字节到 64 KiB。
   - **说明**（可选）：对 Agent 可见。
3. 在对话里使用：

```bash
curl -s -H "Authorization: Bearer $DSH_VAULT_GITHUB_TOKEN" https://api.github.com/user
curl -s -u "$DSH_VAULT_ALIYUN_OSS_ID:$DSH_VAULT_ALIYUN_OSS" https://example.com/
```

Agent 可以调用 `vault_list` 查看名称、变量名、配套 ID 和说明，拿不到密钥值。

## 安全模型

| 关注点 | 行为 |
| --- | --- |
| 存储 | 存在 `~/.dsh/.credentials.yaml`（0600）的 `dsh-vault` scope 下，与 dsh 自身的凭证存储共用 |
| 读回密钥值 | 界面、HTTP 桥、Agent 工具都读不到，只返回元数据 |
| 在 bash 里打印 | 密钥值通过环境变量进入进程；任何包含它的工具结果会被替换成 `[REDACTED:vault]` |
| 编码形式 | base64、base64url、URL 编码、JSON 转义后的值同样打码 |
| 过短的值 | 少于 6 个字符的值会被拒绝，因为短字符串打码会破坏正常文本 |
| 伪造的 HTTP 调用 | 仅 POST，必须带 `x-dsh-vault: 1`，拒绝 `Sec-Fetch-Site: cross-site`，`Origin` 的主机必须等于 `Host`，仅回环客户端，请求体上限 128 KiB |
| 配套 ID | 按公开信息处理：`vault_list` 会列出、界面会显示、系统提示里给出变量名，**不打码** |

打码钩子注册在 `tools/post-execute` 最内层，所以会话记录、日志和溢出文件只会看到打码后的文本。它是兜底措施：系统提示仍然要求 Agent 不要把密钥打印或发送到用户没要求的地方。

## 配置

无需配置。各项上限是 `lib/index.js` 里的常量：名称 `/^[a-z][a-z0-9-]{0,47}$/`，密钥值 6 – 65536 字符，ID 值最多 512 字符，说明最多 300 字符。

## HTTP 桥

三个接口都是 `POST`、`content-type: application/json`，并带 `x-dsh-vault: 1` 请求头：

- `/api/dsh-vault/list` → `{ ok, available, secrets: [{ id, env, idEnv?, identifier?, description, createdAt, updatedAt, updates30d, uses, lastUsedAt? }] }`
- `/api/dsh-vault/set` ← `{ id, value?, identifier?, description? }`；空字符串的 value 表示保留原密钥，不传 identifier 表示保留原 ID，传空字符串表示清除
- `/api/dsh-vault/delete` ← `{ id }`

## 开发

```sh
npm test
```

`test/vault.test.js` 用 `node --test` 运行，覆盖变量命名、输入校验、各种编码形式的打码、HTTP 桥防护、配套 ID 流程、不重填密钥的编辑、删除，post-execute 打码钩子，以及更新频率排名和调用计数。

## 许可

MIT
