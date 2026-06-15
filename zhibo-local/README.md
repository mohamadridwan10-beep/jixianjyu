# 泉州集贤教育志愿推荐系统2026 本地版

这个目录是泉州集贤教育志愿推荐系统2026的本地启动版，保留登录流程。

## 启动

```bash
npm start
```

打开：

```text
http://127.0.0.1:47278
```

平板直播使用：

```bash
npm run start:tablet
```

电脑和平板需要在同一个 Wi-Fi 下，平板打开脚本打印出来的局域网地址。

没有原后台账号时：

```bash
npm run start:offline
npm run start:tablet:offline
```

## 说明

- 前端静态包已复制到 `public`。
- `/api` 请求会转发到原线上后台，数据和线上保持一致。
- `public/imported-data` 保存离线主查询使用的本地数据包。
- 本地离线模式会优先读取 `public/imported-data/upstream/fujian-snapshot.json`，可显示已同步的真实专业、分数和位次。
- 登录使用本地账号 `zhongfajin`；本地不会写入或保存明文密码。
- 如果重启后要继续用本地账号读取原后台数据，可以运行 `start-local.ps1`，按提示输入原后台账号密码；脚本只在本次进程内使用，不写入文件。
- 需要重新同步原后台数据时，临时设置 `UPSTREAM_USERNAME` 和 `UPSTREAM_PASSWORD` 后运行 `npm run sync:data`，账号密码不会写入文件。
- 如果要换端口：

```bash
$env:PORT=47279; npm start
```
