# 剑网3 苍生铸世（50级）莫问·悟 配装与 DPS 计算器

基于 [jx3dps-online/jx3dps-online-public](https://github.com/jx3dps-online/jx3dps-online-public)（BSD 3-Clause）二次开发，新增 **苍生铸世 50 级「莫问·悟」** 心法模块、16 帧/秒多档加速武学助手模拟器及专属 **「加速收益」** 对比视图。

## 在线体验

- **莫问·悟直达入口**：https://wohehuoguo.github.io/jx3-mowen-wu-calc/dps/w_mw
- **计算器首页**：https://wohehuoguo.github.io/jx3-mowen-wu-calc/

## 莫问·悟模块特性

- **魔盒 50 级解包技能系数**：`徵·悟 (212)`、`商·悟 (964)`、`商·悟(DOT)`、`清绝影歌·悟 (766)`、`不愧君·悟 (1832)`、`高山流水·悟 (1690 / 额外 296)`、`宫·影 (64)`。
- **全 11 档核心加速阈值自动跨档算 DPS**：内置 `0 / 10 / 218 / 445 / 682 / 928 / 1185 / 1452 / 1728 / 2024 / 2340` × 5 档延迟（共 55 组）武学助手循环，换装、换附魔、吃加速小药、全局寻优均自动跨档重算。
- **专属「加速收益」对比视图**：在「收益图表」→「加速收益」标签页直观查看当前配装在各加速阈值的理论 DPS 与收益差值。

## 本地开发与构建

```bash
# 安装依赖
npx pnpm@10.34.5 install --frozen-lockfile

# 重新生成莫问·悟多档加速循环 JSON
node scripts/generate-mowen-wu-cycles.mjs

# 运行端到端数值验证
./node_modules/.bin/jest src/心法模块/心法/莫问_悟/__tests__/verify.test.ts

# 启动本地开发服务
npm run dev

# 构建 GitHub Pages 产物
PUBLIC_URL=/jx3-mowen-wu-calc GENERATE_SOURCEMAP=false node --max-old-space-size=4096 scripts/build.js
```

## License

遵循原项目 [LICENSE](LICENSE)（BSD 3-Clause License）。
