# 泉州集贤教育志愿推荐系统2026 本地版

这个目录以后专门维护「泉州集贤教育志愿推荐系统2026」本地版。

## 当前入口

主项目目录：

```text
zhibo-local
```

本地访问：

```text
http://127.0.0.1:47278/login
```

本地登录：

```text
账号：zhongfajin
密码：使用 jevon 指定的本地密码
```

## 启动

在当前根目录运行：

```bash
npm start
```

启动脚本会提示输入原后台账号密码，用于同步线上数据；这些信息只在本次进程内使用，不写入文件。

如果要让平板在同一个 Wi-Fi 下访问，运行：

```bash
npm run start:tablet
```

脚本会打印可在平板浏览器打开的局域网地址。

如果没有原后台账号，只用本地数据包查询，运行：

```bash
npm run start:offline
```

平板离线直播使用：

```bash
npm run start:tablet:offline
```

脚本会输出类似下面的平板访问地址，平板和电脑需要在同一个 Wi-Fi 下：

```text
http://电脑局域网IP:47278/login
```

也可以进入子目录启动：

```bash
cd zhibo-local
npm start
```

## 系统说明

- 前端静态包保存在 `zhibo-local/public`。
- 本地服务入口是 `zhibo-local/server.js`。
- `/api` 请求会转发到原线上后台，所以数据和线上保持一致。
- 本地离线查询使用 `zhibo-local/public/imported-data` 的数据包。
- 没有原后台账号时，系统会进入本地离线模式，主查询会优先读取已同步的 `zhibo-local/public/imported-data/upstream/fujian-snapshot.json`。
- 本地登录账号由本地服务校验，密码只保存哈希，不保存明文。
- GitHub 交付范围以本系统为主，旧的福建春考复刻文件不作为默认交付内容。

## 验证流程

1. 打开 `http://127.0.0.1:47278/login`
2. 使用本地账号登录
3. 进入后台 `/admin`
4. 返回首页
5. 选择福建、物理、输入分数，点击查询，确认冲稳保表格返回
