# 课余拾光 2.0 · Student Time Tracker

大学生课余时间规划、专注与成长打卡系统。纯前端多视图单页应用，无需后端和登录。

**在线体验**：[https://hmhmhm-maker.github.io/student-time-tracker/](https://hmhmhm-maker.github.io/student-time-tracker/)

## 主要功能

- **今日**：今日节奏环、今日要事、心情打卡、专注入口、最近足迹
- **时间规划**：ECharts 实时时间分配图、滑杆联动、AI 平衡指数、一键均衡、AI 节奏建议
- **专注空间**：25 / 45 / 60 分钟番茄钟、后台计时、专注记录与统计
- **数据洞察**：近 7 天趋势、5 周活跃热力图、AI 成长周报、成就徽章、打卡记录
- 深色模式、移动端底部导航、数据本地持久化、CSV 导出、删除撤销
- ECharts CDN 失败时自动使用本地副本，再失败降级为纯 CSS 图表
- PWA 支持：手机浏览器可安装到主屏幕，离线也能打开应用外壳

## 手机安装

用 Android / iPhone 浏览器打开线上地址：

1. Android Edge / Chrome：菜单 →「安装应用」或「添加到主屏幕」；
2. iPhone Safari：分享按钮 →「添加到主屏幕」；
3. 安装后可从桌面图标以独立窗口打开，断网也可继续使用。

## 技术栈

- HTML5
- CSS3（CSS 变量、响应式、深色模式）
- 原生 JavaScript（SPA 哈希路由、状态管理、localStorage）
- ECharts 5.5.1

## 本地运行

```bash
# 直接双击 index.html 也可以
python -m http.server 8000
```

打开 `http://localhost:8000`。

## 数据说明

所有数据保存在浏览器 `localStorage`，不会上传到服务器。首次访问会自动生成少量带「示例」标签的打卡和任务，可自行删除或清空。

## AI 说明

项目中的「AI 小助手」「AI 周报」「AI 节奏建议」是本地规则型智能引擎，不会调用大语言模型，也不是机器学习训练模型。它使用可解释的权重、L1 距离、规则阈值和最大余数法生成评分与建议；开发过程使用了 AI 辅助编程。
