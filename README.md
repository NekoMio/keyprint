# Keyprint

在浏览器中生成具有指定指纹后缀的 OpenPGP v4 密钥对。优先使用 WebGPU，不可用时自动回退到 CPU。搜索在 Web Worker 中运行，无需计算后端、CUDA 或 GnuPG。

## 本地运行

需要 Node.js 24、pnpm 12 和 Python 3（仅用于本地静态服务）。

```sh
git clone https://github.com/NekoMio/keyprint.git
cd keyprint
pnpm install --frozen-lockfile
pnpm dev
```

打开 <http://127.0.0.1:8080/>。修改源码后运行 `pnpm build` 并刷新页面。部署时只需将 `dist/` 发布到可信的 HTTPS 静态站点，确保 `.mjs` 按 JavaScript 提供。OpenPGP.js 和 Tailwind CSS 在构建时打包到本地，不依赖 CDN。

## 规则

只匹配主密钥指纹的末尾，不区分大小写。`0–9` 和 `A–F` 匹配自身；`G–Z` 表示任意十六进制字符，同一字母必须取相同值。不同字母也可以取相同值。

| 示例 | 匹配条件 |
| --- | --- |
| `CAFE` | 以 CAFE 结尾 |
| `X{6}` | 最后六位相同 |
| `(XY){3}` | 同一组两位字符重复三次 |
| `ABCD\|8888` | 以 ABCD 或 8888 结尾 |

每条展开后最多 40 位，最多 16 条，共 256 个字符。每增加一位固定字符，平均计算量约增至 16 倍。

## 生成与导出

支持 Ed25519、RSA 2048/3072/4096 和 NIST P-256/384/521。可设置公开的名称与邮箱。每对密钥从当前时间向前逐秒搜索，默认回溯 180 天，耗尽后换新密钥继续。主密钥创建时间采用匹配的时间戳，可能早于实际生成时间。

命中后使用 Web Crypto 复核指纹，重新签署用户身份和加密子密钥。可分别下载公钥、私钥和撤销证书。私钥口令可选，留空时导出未加密私钥。只有公钥适合公开分享。后缀并不能证明身份，验证时需核对完整指纹。

## 测试

```sh
pnpm test      # 规则、指纹计算、密钥导出和撤销
pnpm test:gpu  # 需要可用的 WebGPU 适配器，使用 Dawn 对照 CPU 结果
```

## 致谢

搜索思路和规则语法源自 [gpg-fingerprint-filter-gpu](https://github.com/cuihaoleo/gpg-fingerprint-filter-gpu)。密钥处理使用 [OpenPGP.js](https://github.com/openpgpjs/openpgpjs)。
