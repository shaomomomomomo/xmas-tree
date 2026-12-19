# 部署指南 · 让链接真的能给朋友用

> **为什么必须部署？**
> `public/index.html` 是纯前端页面，没有任何服务器时它会退化成「本机体验模式」：
> 树和留言都存在你手机/电脑浏览器的 localStorage 里。
> 你自己打开分享链接是好的，但**换设备、发给朋友就会提示“找不到这棵树”**——
> 这不是 bug，而是没有服务器的网页的固有边界。
> 想让朋友真的能进来挂挂件、留言，只要把 `server.js` 跑在一个有域名的地方（下面三种任选）。
> 跑起来之后，同一个 `index.html` 会自动切到「在线模式」，分享链接变成 `https://你的域名/t/xxxx`，二维码也可扫。

---

## 方案 A：免费托管（最快，5 分钟，不用买服务器）

适合：临时玩一次、不想碰命令行。

1. 把 `圣诞树项目源码.zip` 解压，得到一个文件夹（里面有 `server.js`、`public/`、`package.json`）。
2. 选一家支持 Node 的免费平台，注册后「New Project → 上传/导入这个文件夹」：

   | 平台 | 说明 |
   |---|---|
   | **Zeabur**（zeabur.com） | 中文界面，支持直接拖 zip，自动识别 `npm start`，免费额度够用 |
   | **Render**（render.com） | New → Web Service，Build 留空，Start Command 填 `npm start`，选 Free 计划 |
   | **Railway / Fly.io** | 同理，识别 Node 后直接部署 |

3. 平台会给一个 `https://xxx.zeabur.app` 之类的域名 → 用手机打开，就是正式版。
4. 想用自己的域名：在平台里绑定域名 + 按提示加 CNAME 解析即可。

> ⚠️ Render 免费实例 15 分钟无访问会休眠，第一次打开要等 30 秒左右。
> ⚠️ 免费平台的磁盘是临时的，**重新部署会清空 data/db.json（也就是所有树和留言）**。
> 12/24 那几天别重新部署；要稳妥就选方案 B 并挂个数据盘，或把 `DATA_DIR` 指到持久目录。

---

## 方案 B：自己的云服务器（最稳，推荐正式用）

前提：一台 Linux 服务器（阿里云/腾讯云轻量 1 核 2G 就够）+ 一个已备案域名（微信里打开必须备案 + HTTPS）。

```bash
# 1. 装 Node（>=16）
curl -fsSL https://deb.nodesource.com/setup_18.x | sudo -E bash -
sudo apt install -y nodejs

# 2. 上传代码并启动
mkdir -p /opt/xmas && cd /opt/xmas
# 把 server.js、public/、package.json 传上来（scp 或 sftp）
PORT=3000 node server.js        # 先手动跑一下，确认能访问 http://IP:3000

# 3. 用 pm2 常驻
sudo npm i -g pm2
pm2 start server.js --name xmas
pm2 save && pm2 startup
```

Nginx 反代 + HTTPS（证书用 certbot 免费签）：

```nginx
server {
  listen 80;
  server_name tree.example.com;
  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
  }
}
```

```bash
sudo apt install -y nginx certbot python3-certbot-nginx
sudo certbot --nginx -d tree.example.com    # 自动配 443 并续期
```

跑通后：
- 首页 `https://tree.example.com/`
- 分享链接 `https://tree.example.com/t/<树id>`
- 二维码指向同一个链接，微信扫码可直接进。

数据在 `data/db.json`，**备份就复制这一个文件**：

```bash
cp data/db.json ~/db-$(date +%m%d-%H%M).json
```

---

## 方案 C：只在同一个 Wi-Fi 里玩（零成本，不对外）

```bash
node server.js
# 手机和电脑连同一个 Wi-Fi，手机浏览器打开 http://电脑内网IP:3000
```

适合家里人凑一起挂树，不用域名。出了这个 Wi-Fi 就打不开了。

---

## 上线后的自检清单

1. 打开首页 → 输入昵称 → 选一棵树 → 「种下这棵树」。
2. 点「分享」→ 复制链接 → **用另一台手机**打开：能看到同一棵树（而不是“找不到这棵树”）。
3. 在另一台手机上挂 2 个挂件、写一句留言、提交 → 回到第一台手机刷新：挂件在，留言显示「🔒 未到时间」。
4. 点「存成海报」→ 长按保存 → 微信扫海报上的二维码，能进同一棵树。
5. 12/24 20:00 之后（或本地用 `npm run dev` 把时间提前）→ 留言全部解锁。

## 常见坑

- **微信里打开一片空白**：域名没备案 / 没 HTTPS，微信会拦。用浏览器打开正常就说明是这个问题。
- **端口被占**：`PORT=8080 node server.js` 换端口。
- **数据丢了**：多半是重新部署覆盖了容器磁盘，见方案 A 的警告。
- **想提前看解锁效果**：`npm run dev`（把 `REVEAL_AT` 改成 2026-12-01）。
