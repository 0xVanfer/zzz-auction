# Cloudflare Pages 与域名配置

## 速览

站点以静态文件方式部署在 Cloudflare Pages，项目名 `zzz-auction`。Pages 已连接 GitHub 仓库，推送 `main` 会触发自动构建与发布。生产地址 `https://zzz-auction.pages.dev`，自定义域名 `https://zzz-auction.vanfer.tech` 已绑定并生效。

## 仓库与部署文件

页面运行只依赖三部分文件。

| 文件 | 数量 | 说明 |
| --- | --- | --- |
| `index.html` | 1 | 页面主体 |
| `data/catalog.json` | 1 | 355 条藏品总目录 |
| `icons/<稳定ID>.png` | 355 | 页面引用的常规图标，按品类品质轮廓价值序号命名 |
| `icons/category/*.png` | 6 | 品类图标，页面所有品类名称前使用 |

仓库入库文件除上述基础运行文件外，还包括登记表、模板库、内部文档、工具脚本、回归测试与 `.gitignore`。Git 接入后若 Pages 构建输出目录为仓库根目录，这些文件都会随构建公开。页面不请求 `tests/`、`tools/` 与 `sources/` 下的任何文件，部署包带不带这些目录都不影响页面。原图、放大图、拼图、识别结果与本地状态不入库。页面只使用相对路径，没有后端调用与外部资源。

## Pages 项目与域名

| 项 | 值 |
| --- | --- |
| 项目名 | `zzz-auction` |
| 账号 | vanfer |
| Account ID | 控制台概览页可见 |
| 生产地址 | `https://zzz-auction.pages.dev` |
| 自定义域名 | `zzz-auction.vanfer.tech` |
| 域名状态 | active |
| 验证方式 | HTTP |
| Zone ID | 域名概览页可见 |
| 部署方式 | 连接 GitHub 仓库，推送 `main` 自动构建 |

域名绑定通过 Cloudflare API 完成。发布由 Git 推送触发，不需要手工上传。

## DNS 要求

自定义域名需要一条 CNAME 记录。

| 项 | 值 |
| --- | --- |
| 类型 | CNAME |
| 名称 | `zzz-auction` |
| 目标 | `zzz-auction.pages.dev` |
| 代理状态 | 开启 |

记录生效后 Pages 签发证书并接管流量。

## 更新流程

1. 在本地运行 `python3 tools/check.py` 与 `python3 tools/check_quality.py`，确认数据与品质无问题。
2. 运行 `bash tests/run.sh 2`，两轮回归与覆盖率都通过。
3. 启动静态服务后运行 `node tools/visual_check.js`，全部检查与控制台异常通过。第 2 步与第 3 步可以用 `bash tools/pre_push.sh` 一条命令跑完。
4. 本地提交改动；需要上线时再推送 `main`。
5. Cloudflare Pages 从 GitHub 拉取 `main` 并自动构建发布。

## 要点回顾

- 站点是纯静态部署，页面只依赖总目录与图标。
- 推送 `main` 触发自动构建，不需要手工上传。
- 自定义域名靠一条开启代理的 CNAME 记录。
- 上线前跑两轮回归与视觉检查，两道关由 `tools/pre_push.sh` 串起来。
- 当前规模与图像尺寸适合直接部署，无需为体积改动格式。
