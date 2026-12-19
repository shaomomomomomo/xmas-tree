# 🎄 圣诞树 · 挂件留言墙

一棵会「藏话」的圣诞树。你把链接发给朋友，朋友挑挂件挂到树上、写一句话；
**挂件立刻看得见，留言统一封存到 2026 年 12 月 24 日 20:00 才一起打开。**

零依赖：只有 Node.js 标准库 + 一个单文件前端，`node server.js` 就能跑。

---

## 1. 它会做什么

| 环节 | 说明 |
| --- | --- |
| 选昵称 | 种树的人先填昵称（≤12 字） |
| 选树 | 10 种手绘 SVG 卡通圣诞树：经典松绿 / 落雪银松 / 糖果甜心 / 冰蓝水晶 / 彩虹糖豆 / 极简线稿 / 复古剪纸 / 霓虹夜色 / 木质手绘 / 香槟金奢 |
| 分享 | 私信（系统分享面板 / 复制链接）+ 朋友圈（自动生成带二维码的海报，长按保存即可发图） |
| 客人进来 | 打开链接 → 填昵称或勾选匿名 → 从 15 种挂件里挑 → 在树上点一下放置（可拖动、缩放、旋转、删除）→ 写留言 |
| 解密 | 留言在服务端就被锁住，12-24 20:00 之前任何接口都不会返回内容；到点自动刷新成「留言墙」 |
| 挂件 | 立即出现在树上，所有人可见，先到先挂 |

15 种挂件：彩球、星星、拐杖糖、铃铛、雪花、礼物、姜饼人、雪人、圣诞帽、圣诞袜、松果、蜡烛、驯鹿、棒棒糖、冬青。

---

## 2. 目录结构

```
christmas-tree/
├── server.js            # 服务端（Node 标准库，无 npm 依赖）
├── package.json
├── public/
│   └── index.html       # 前端全部代码（HTML + CSS + JS 单文件）
├── data/
│   └── db.json          # 运行后自动生成的数据文件
└── README.md
```

前端是**单文件**，把 `public/index.html` 直接发给别人、双击打开也能用 —— 此时自动进入
「本机体验模式」：数据存在浏览器 localStorage，分享链接只在同一台设备有效。想真正跨设备
收集留言，就跑 `server.js`。

---

## 3. 跑起来

```bash
# 需要 Node.js 16 以上（推荐 18/20）
node -v

cd christmas-tree
node server.js
# 🎄 圣诞树服务已启动: http://localhost:3000
```

手机想看效果：电脑和手机连同一个 Wi-Fi，用 `http://<电脑内网IP>:3000` 打开。

### 环境变量

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `PORT` | `3000` | 端口 |
| `HOST` | `0.0.0.0` | 监听地址 |
| `DATA_DIR` | `./data` | 数据目录 |
| `REVEAL_AT` | `2026-12-24T20:00:00+08:00` | 留言解封时间，ISO 字符串。想本地测「解锁后」的样子就设成过去的时间 |

```bash
# 本地调试：把解封时间设成过去，直接看留言墙
REVEAL_AT='2026-12-01T00:00:00+08:00' node server.js
```

---

## 4. 部署

任何能跑 Node 的地方都行（1 核 1G 的轻量服务器足够，几百人玩没压力）。

```bash
# 1. 上传整个目录到服务器
scp -r christmas-tree root@your-server:/opt/

# 2. 用 pm2 常驻
npm i -g pm2
cd /opt/christmas-tree
pm2 start server.js --name xmas-tree
pm2 save && pm2 startup

# 3. Nginx 反代 + HTTPS（微信里访问必须是 https，否则分享受限）
```

```nginx
server {
    listen 443 ssl http2;
    server_name your-domain.com;
    # ssl_certificate ...; ssl_certificate_key ...;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
    }
}
```

> ⚠️ 微信内置浏览器对**未备案域名**会拦截（提示「已停止访问该网页」）。正式发朋友圈请用已备案域名 + HTTPS。

数据就一个 `data/db.json`，备份/迁移把它拷走即可。

---

## 5. 接口

所有接口返回 `{ ok: true, ... }` 或 `{ ok: false, error: "..." }`。

### `GET /api/health`

```json
{ "ok": true, "revealAt": 1798113600000, "serverTime": 1797711454263 }
```

前端用它判断「有没有部署服务端」，失败就退化为本机体验模式。

### `POST /api/trees` 创建一棵树

```json
// 请求
{ "nickname": "小满", "skin": "candy" }

// 响应 201
{ "ok": true, "tree": { "id": "B3j4KG0J", "nickname": "小满", "skin": "candy", ... } }
```

`skin` 取值：`classic | snow | candy | ice | rainbow | minimal | paper | neon | wood | gold`

### `GET /api/trees/:id` 读取一棵树

```json
{
  "ok": true,
  "tree": {
    "id": "B3j4KG0J",
    "nickname": "小满",
    "skin": "candy",
    "revealAt": 1798113600000,
    "revealed": false,
    "cardCount": 3,
    "ornaments": [
      { "oid": "VLs4j7", "type": "star", "color": "#f2c94c",
        "x": 0.42, "y": 0.3, "s": 1.2, "r": -8, "cardId": "kp9dobq8" }
    ],
    "messages": null
  }
}
```

`messages` 在解封前恒为 `null`——留言内容根本不下发，前端无从「扒」。

### `POST /api/trees/:id/cards` 挂挂件 + 留言

```json
// 请求
{
  "nickname": "阿柚",
  "anonymous": false,
  "message": "今年也一起看雪吧，圣诞快乐。",
  "ornaments": [
    { "type": "star", "color": "#f2c94c", "x": 0.42, "y": 0.3, "s": 1.2, "r": -8 }
  ]
}

// 响应 201
{ "ok": true, "tree": { ... }, "card": { "id": "kp9dobq8" } }
```

- `x` / `y`：挂件在树画布上的**归一化坐标**（0–1，左上角为原点），服务端 clamp 到 0.04–0.96
- `s`：缩放 0.6–1.9；`r`：旋转 -60°–60°
- 一张卡最多 8 个挂件，一棵树最多 300 张卡
- 同一 IP 10 分钟最多 30 次写操作

---

## 6. 数据结构（data/db.json）

```json
{
  "trees": {
    "B3j4KG0J": {
      "id": "B3j4KG0J",
      "nickname": "小满",
      "skin": "candy",
      "createdAt": 1797711454290,
      "cards": [
        {
          "id": "kp9dobq8",
          "nickname": "阿柚",
          "anonymous": false,
          "message": "今年也一起看雪吧，圣诞快乐。",
          "createdAt": 1797711456862,
          "ornaments": [
            { "oid": "VLs4j7", "type": "star", "color": "#f2c94c",
              "x": 0.42, "y": 0.3, "s": 1.2, "r": -8 }
          ]
        }
      ]
    }
  }
}
```

写入采用 `tmp + rename` 原子写，掉电不会写坏文件；解析失败会自动备份成 `db.json.broken-<时间戳>`。

---

## 7. 想改点什么

**改解封时间**：`server.js` 顶部 `REVEAL_AT`（或环境变量）。前端倒计时读的是接口返回值，不用改。

**改树 / 挂件**：都在 `public/index.html` 里，两块数据一眼能找到：

- `const SKINS = [...]` —— 10 棵树。每棵树是一组配色 + 开关：
  `cTop / cBottom` 层色、`ball` 内置彩球、`star` 顶星、`garland` 彩带（`tinsel` 亮片 / `dots` 灯串 / `neon`）、
  `snowBand` 落雪、`icicles` 冰柱、`stripes` 糖果条纹、`face` 小脸、`style` 画风（`solid/line/paper/neon/wood`）。
- `const ORNAMENTS = [...]` —— 15 个挂件，每个是 `draw(color) => '<svg 内容>'`，
  在 100×100 的坐标系里画，`colors` 是可选配色（放置时随机取一个）。

加一棵树：往 `SKINS` 里加一项、把 `id` 也加进 `server.js` 的 `SKIN_IDS`（服务端会校验）。
加一个挂件：往 `ORNAMENTS` 加一项，`id` 加进 `server.js` 的 `ORNAMENT_IDS`。

**改文案**：`viewHome()` 里的标题和副标题、`sheetShare()` 里的分享说明。

---

## 8. 关于「发朋友圈」

网页没法直接调起朋友圈发布（微信没有开放这个接口）。所以这里给了两个真实可用的路子：

1. **海报**：点「存成海报发朋友圈」，前端用 Canvas 把树 + 二维码 + 留言数画成一张 750×1260 的图，
   长按保存，发朋友圈时配图即可，别人扫码进树。
2. **复制链接**：粘在朋友圈文字里，或私信发出去。

在微信里打开页面后，点右上角「···」→「发送给朋友」是原生支持的。

> 二维码用的是 jsDelivr 上的 `qrcode-generator`（约 20 KB），加载不到时会自动降级成一段文字链接说明，不影响使用。

---

## 9. 想做成小程序？

前端逻辑可以直接搬：把 `index.html` 里 `treeBody()` / `ORNAMENTS` / 接口调用拆成组件，
页面结构改成 `pages/tree/tree.wxml`，`fetch` 换成 `wx.request`（域名要在小程序后台配成 request 合法域名）。
或者最省事：小程序里放一个 `<web-view src="https://your-domain.com/t/xxx">`，一天就能上架。
`onShareAppMessage` 里把 `shareUrl()` 换成 `/pages/tree/tree?id=xxx` 即可拿到小程序原生分享卡片。

---

## 10. 自测清单

```bash
node server.js

curl -s localhost:3000/api/health
curl -s -X POST localhost:3000/api/trees \
  -H 'Content-Type: application/json' \
  -d '{"nickname":"小满","skin":"candy"}'
# 拿返回的 id，再挂一个挂件
curl -s -X POST localhost:3000/api/trees/<id>/cards \
  -H 'Content-Type: application/json' \
  -d '{"nickname":"阿柚","message":"圣诞快乐","ornaments":[{"type":"star","color":"#f2c94c","x":0.5,"y":0.4}]}'
# 解封前：messages 应为 null
curl -s localhost:3000/api/trees/<id>
```

浏览器里再走一遍：种树 → 分享 → 换个无痕窗口打开链接 → 挂挂件写留言 → 回原窗口看挂件是否出现、留言是否仍然封存。
