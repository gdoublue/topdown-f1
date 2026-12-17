# 竞速大厅素材

大厅和备赛房间共用 [public/lobby](../public/lobby/) 中的本地 WebP 图片。大厅不需要加载完整的 3D 车模。

- [维修区背景](../public/lobby/pitlane.webp) 由内置 `image_gen` 生成，转为 WebP 后保存为 `public/lobby/pitlane.webp`。按钮、标题和赛车由前端单独绘制。
- 8 张透明赛车预览图来自项目的 [Three.js 车模](../src/render3d/car/index.js)。文件名对应 [赛车配置](../src/game/ai.js) 的 `livery` 字段，依次为 `ferrari.webp`、`redbull.webp`、`aston.webp`、`mercedes.webp`、`cyber.webp`、`su7ultra.webp`、`yangwang.webp` 和 `offroad.webp`。预览展示车型的默认车号，比赛中的车号由席位决定。
- 赛道图由 [trackThumb.js](../src/ui/trackThumb.js) 根据赛道几何数据绘制，黄点标记起点。

## 更新车型预览

新增涂装时，用 `preloadCars` 加载模型，再用 `createCarMesh` 创建展示车。当前预览使用 1664 × 800 透明画布、16° 透视相机、`RoomEnvironment` 环境光和能接收阴影的透明地面。相机位于车辆前侧，方程式赛车的相机位置为 `(6.6, 2.04, -7.5)`，对准 `(0.2, 0.39, 0)`。根据车型高度微调构图，保留轮胎下方阴影和左右留白。将透明 WebP 保存到 `public/lobby/<livery>.webp`。

## 背景生成提示词

```text
Use case: stylized-concept. A single full bleed 16:9 wide 2K high-end 3D arcade racing game environment background plate. A sunny futuristic coastal grand prix pit apron, blue and cyan with warm sunlight glinting in from the upper left. Like a beautifully art directed premium automotive commercial, vivid, crisp, slightly stylized 3D with realistic materials, optimistic summer atmosphere, strong sweeping architectural perspective. The camera is low at the edge of a modern open-sided racing garage looking across a broad EMPTY dark blue-gray satin asphalt apron towards a distant seaside skyline. Critical composition: horizon and low pit barrier at about 37 percent from the top. Entire lower 60 percent is spacious uninterrupted flat asphalt, with a subtle fine aggregate surface texture, some soft sunlight reflecting in the tarmac, faint tire traces, a few thin white and cyan diagonal parallel racing pit paint lines along the far edges in perspective. Leave all of the center foreground perfectly empty and unobstructed for a future car. Above the far barrier, a bright cerulean blue sky with billowing painterly sunlit cumulus clouds and thin sweeping white contrails, blue hills and distant futuristic high rises across the water in atmospheric haze, a few palm trees and fluttering banners around the track. A striking sculptural white cantilevered grandstand with sweeping white fins enters from the right edge, a distant elegant Ferris wheel on the left. Tiny coral red racing details. Sunlight, clean shadows, layered depth, dynamic diagonals, polished finish. No people, absolutely NO vehicles, NO cars, no markings in the center, NO writing, no typography, no words, no logos, no interface or overlays, no watermark.
```
