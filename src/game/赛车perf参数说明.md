# 赛车 perf 参数说明

`AI_CONFIGS`（本文件同目录 `carConfigs.js`，由 `ai.js` 转导出）里每辆车的 `perf` 就是这辆车的全部物理性能。
装配时 `applyCarConfig()` 会给每辆车复制一份独立的 `perf`（`car.perf = { ...cfg.perf }`），
所以实时调校只影响本车，不会污染配置表。

> 玩家自定义自动驾驶脚本能看到的字段（`car.perf` 只读视图）另见仓库根目录
> `driverPrompt.md` / `autopilot-doc.md`；本文档说明的是**配置表里每个字段的物理含义、实际生效位置与已移除项**。

---

## 1. 生效链路

| 环节 | 代码位置 | 读到的字段 |
| --- | --- | --- |
| 纵向物理（油门 / 刹车 / 滑行） | `src/car/physics.js`、`src/car/powertrain.js`、`src/car/braking.js` | `maxSpeed` `accelMult` `highSpeedAccel` `brakeMult` `powerKW` `massKg` `launchAccel` `naturalVmax` |
| 转向物理（轴距、抓地和摩擦圆） | `src/car/physics.js`、`src/car/handling.js` | `chassis` `latGrip` `maxOmega` `brakeMult` `steerRate` |
| 默认 AI 弯速表 | `src/game/zenithDriver.js` `getSpeedProfile()`，两款电动街车和板车沿用 `superDriver` | `chassis` `brakeMult` `maxSpeed` `latGrip` `maxOmega` |
| 可选 geminiDriver 弯速表 | `src/game/geminiDriver.js` `getApexReleaseCap()` | `chassis` `brakeMult` `maxSpeed` `latGrip` `maxOmega` `cornerGripMult` |
| 内置 AI 刹车规划 | `src/car/braking.js`、`src/game/brakePlan.js`、`src/game/zenithDriver.js`、`src/game/astraLine.js` | `chassis`、`brakeMult` |
| `car.vTarget`（给玩家脚本 / 旧算法的目标速度表） | `src/game/ai.js` `buildCarVTarget()` | `maxSpeed` `latGrip` `maxOmega` `brakeMult` `cornerGripMult` |
| 旧算法：`driveApexHunter` / `driveVectorPursuit` / `driveSmoothCruiser` 已不再用于正式车手；`superDriver` 现用于 vs 模式同队二号车（见 `secondSeatConfig()`） | `src/game/ai.js` | `superDriver` 读 `brakeMult` / `latGrip` / `maxOmega`；老旧算法读 `car.vTarget`（间接吃上表字段） |
| 车卡面板 / 实时调校 | `src/ui/menuPanels.js`、`src/game/tuner.js` | `maxSpeed` `latGrip` + 调校项 |
| 服务端圈速校验（理论下限） | `server/services/lapValidation.js` → `estimateStraightTimeMs()` | `maxSpeed` `accelMult` `highSpeedAccel` `powerKW` `massKg` `launchAccel` `naturalVmax` |

`PHYS`（`src/config.js`）提供默认参数，含 `latGrip = 45`、`maxOmega = 3.4`、沥青极速 `100 m/s`。
电车与越野车的制动基准为 `PHYS.brake = 61.6 m/s²`，各车再乘自己的倍率。

---

手动驾驶和联机自车使用相同的输入与积分路径。键盘按键经过速度相关的转向曲线，触屏踏板模式保留连续开度。转向响应、摩擦圆和弯道横坡共同决定实际航向变化。

多车同场时，每个物理步先调用 `src/car/slipstream.js` 的 `updateSlipstreams(cars, dt)`，再逐车调用 `stepCar()`。两车都在主路上同向行驶且超过 90 km/h 时，后车在前车尾部 70 米内可获得减阻。减阻随速度、净车距、横向偏移和航向差变化，最后 2 米逐渐减弱。多车只取最大值，驶出尾流后保留已获得的车速。

`car.slipstream` 是当前气动减阻比例，范围为 0 到 0.18。联机观战时，远端车的减阻读数由本地插值车位估算。

方程式车的 `perf.maxSpeed[0]` 是无尾流、平路、全油门时的平衡速度。模型用它标定单位质量的轮上功率。原加速曲线已含风阻，计算时先加回无尾流阻力得到驱动力，再用功率除以车速限制驱动力。油门只控制驱动力，最终扣除当前阻力。

游戏将高速总阻力中受尾流影响的比例标定为 `PHYS.formulaAeroShare = 0.8`。持续减阻 `r` 时的平衡速度为 `perf.maxSpeed[0] / Math.cbrt(1 - 0.8 * r)`。以法拉利为例，减阻 0%、9%、18% 分别对应约 360、369、379 km/h。抽头后立即恢复风阻，速度逐步回落。AI 的直道速度表按最强尾流预留余量，弯道仍受抓地和制动约束。运行 `node --test scripts/slipstream-check.mjs` 可验证。

方程式车在 `src/car/braking.js` 中按速度线性插值。每隔 50 km/h，从 0 到 350 km/h 的基准制动上限依次为 1.6、1.7、2.0、2.6、3.3、4.0、4.8、5.5g，更高车速沿用最后一档。尾流按减阻比例削弱超出 1.6g 的气动部分。查询 `brakeDecel(perf, speed, slipstream)` 得到已计入车型倍率的上限，速度用 m/s，返回值用 m/s²。

方程式车在 162 km/h 以下持续施加超过 94% 的制动压力时，`car.brakeLock` 随车速下降逐步增大。完全抱死时制动效率下降 9%，转向响应下降 40%。松刹后抓地恢复。AI 用 `meanBrakeDecel()` 估算区间减速度，或按逐段速度反推制动点。可运行 `node --test scripts/braking-check.mjs` 验证。

底盘参数保存在 `src/car/handling.js`。车轮转角 `wheelAngle` 以弧度表示，渲染时按内外轮位置分别计算阿克曼转角。`steer` 仍按 ±0.55 的量程提供给仪表与车身动画。胎印和车身贴地采样共用轮心坐标，刹车灯与制动声共用 `brakeLoad()`。

`src/track/surface.js` 给出路面编号。0 为赛道，1 为路肩，2 为草地，3 为铺装缓冲区。后两者均可触发越界提示。上海缓冲区的宽度和渲染使用同一个 `shanghaiEdge()` 函数。物理按车身中心采样，四轮贴地用于显示。

## 2. 字段速查

| 字段 | 单位 | 缺省 | 作用 | 备注 |
| --- | --- | --- | --- | --- |
| `chassis` | 枚举 | 方程式 | `roadEV`、`sportEV`、`truck`、`kart` 对应两台电车、越野车和卡丁车 | 轮位按游戏模型标定，影响转向上限和横摆响应 |
| `maxSpeed` | m/s ×3 | `PHYS.maxSpeed` | `[沥青, 路肩, 草地]`。方程式车主路用平衡速度，电车和越野车保留电子限速。铺装缓冲区用沥青档限速并增加阻力 | 显示换算 ×3.6 = km/h |
| `latGrip` | m/s² | 45 | 最大侧向加速度。过弯极限 `v = √(latGrip × R)` | ÷9.81 = g |
| `maxOmega` | rad/s | 3.4 | 横摆角速度上限，同时调节最大转角 | 同时进 AI 弯速表 |
| `steerRate` | 1/s | 11 | 调整打舵、回正及反打响应 | 影响实际行驶轨迹 |
| `accelMult` | × | 1.0 | 燃油车加速曲线整体倍率（`PHYS.accelCurve × accelMult`） | **电车（有 `powerKW`）不读它，也就不用填** |
| `highSpeedAccel` | × | 1.0 | 超过曲线末速（100 m/s）后的推力倍率 | 配置表不填，调校面板可改 |
| `brakeMult` | × | 1.0 | 制动上限的倍率，方程式车按车速查表 | 同时参与 AI 刹车规划 |
| `powerKW` | kW | 无 | 一旦存在 → 加速改走**功率限制模型** `a = P/(m·v) − k·v²` | 电车专用；填了它 `accelMult` 失效 |
| `massKg` | kg | 2200 | 功率模型的质量 | 仅电车 |
| `launchAccel` | m/s² | 14.0 | 起步抓地极限（功率模型的加速度上限） | 仅电车，≈0-100km/h 时间 |
| `naturalVmax` | m/s | = `maxSpeed[0]` | 风阻标定速度（无电子限速时的空气阻力平衡点） | 配置表不填；`maxSpeed[0]` 仍是硬封顶 |
| `cornerGripMult` | × | 1.0 | 弯速极限系数，同时缩放两张 AI 弯速表与 `car.vTarget` | 配置表不填，调校面板「弯速极限」运行时写入 |

---

## 3. 各车当前实际参数

下表为无尾流时的平路极速，横向 g 为 `latGrip / 9.81`。制动 g 按 200 km/h、无尾流、未抱死的瞬时上限计算。

| 车（id） | maxSpeed m/s（沥青/路肩/草地） | 极速 km/h | latGrip | 横向 g | maxOmega | 加速 | 制动 | 制动 g | steerRate |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 法拉利 #16 `apex-hunter` | 100.0 / 90.0 / 33.6 | 360.0 | 48.2 | 4.91 | 3.75 | `accelMult 1.05` | 1.03 | 3.40 | 13.5 |
| 红牛 #1 `vector-pursuit` | 101.5 / 92.0 / 34.0 | 365.4 | 47.6 | 4.85 | 3.60 | `accelMult 1.03` | 1.04 | 3.43 | 13.8 |
| 阿斯顿 #14 `classic-baseline` | 100.3 / 87.5 / 33.0 | 361.1 | 47.2 | 4.81 | 3.55 | `accelMult 0.99` | 0.98 | 3.23 | 11.0 |
| 梅奔 #44 `mercedes-w15` | 103.2 / 92.8 / 33.6 | 371.5 | 46.5 | 4.74 | 3.50 | `accelMult 1.04` | 1.08 | 3.56 | 12.5 |
| Ai Motor `AiMotor` | 101.5 / 91.8 / 33.6 | 365.4 | 47.0 | 4.79 | 3.40 | `accelMult 1.02` | 1.08 | 3.56 | 13.5 |
| 小米 SU7 Ultra #7 `smooth-cruiser` | 97.2 / 87.5 / 33.6 | 350.0 | 12.75 | 1.30 | 3.50 | `powerKW 790` `massKg 2360` `launchAccel 14.4` | 0.21 | 1.32 | 9.5 |
| 仰望 U9X #9 `yangwang-u9x` | 139.8 / 125.8 / 33.6 | 503.2 | 17.0 | 1.73 | 2.60 | `powerKW 1540` `massKg 2475` `launchAccel 14.8` | 0.22 | 1.38 | 9.5 |
| QQ飞车 新手板车 #8 `qq-kart` | 60.56 / 54.50 / 24 | 218.0 | 24 | 2.45 | 3.40 | `powerKW 400` `massKg 351` `launchAccel 12.1` | 0.42 | 2.64 | 12 |

板车的 D 级、原厂极速 183 km/h 和 0–180 km/h 用时 4.18 秒参考 [QQ 飞车手游 BWIKI 的新手赛车单车数据](https://wiki.biligame.com/qqspeed/模块:QCar/data/新手赛车.json)。本游戏默认调校到 218 km/h，保留 0–180 km/h 的加速时间。实际油门开度达到 75% 时右后喷口点亮蓝焰，松油或制动时熄灭。后轮在铺装路面留下胎印时，印迹外侧会短暂发出蓝紫色火焰。两种特效均不改变动力。直线测试使用 120 Hz、全油门、无尾流。

---

## 4. 已移除的失效参数

### 4.1 `vtGripFactor` / `vtBrakeFactor`（原 6 台车填过，已删除）

- 这两个字段已移除。主力 AI 通过 `getApexReleaseCap()` 复用 `buildCarVTarget()`，方程式车在抓地足够时使用 0.94 的抓地系数并提前开油。重车和低抓地车使用 0.84 的抓地系数和 0.82 的制动系数，提前规划制动距离。
- 通用速度表 `car.vTarget` 默认使用 0.78 和 0.58，供旧算法、玩家脚本和冲线后的巡航使用。

### 4.2 电车（SU7 Ultra / U9X）的 `accelMult`（已删除）

- `stepLongitudinal()` / `estimateStraightTimeMs()` 一旦发现 `perf.powerKW != null` 就走
  `driveAccel()` 的电车功率模型。这个分支不读 `accelMult`，调校面板也对电车隐藏「加速系数」。
- 只有删掉 `powerKW`（退回燃油曲线）时它才可能生效，故配置表中已一并移除。

---

## 5. 与实车标称的差异

- `smooth-cruiser`（小米 SU7 Ultra）按量产版实车标定：
  - 整备质量 `massKg 2360`；电机峰值 1548PS / 1138 kW，但电池与逆变器在高负荷下会掉功率，
    因此 `powerKW` 取**按官方 0-200 km/h 5.86s 反标定的等效轮上功率 ≈790 kW**
    （若直接填峰值 1138 kW，0-200 会跑到约 4.7s，比实车快 1.2s）；
  - `launchAccel 14.4` → 游戏物理积分 0-100 km/h ≈1.99s（官方 1.98s，不含起步时间）；
  - 按同一套参数积分 0-200 km/h ≈5.83s（官方 5.86s、媒体实测 5.82s），0-300 km/h ≈15.8s（实测 ≈15.0s）；
  - `maxSpeed[0] = 97.2 m/s`（350 km/h，实车电子限速）；
  - `brakeMult 0.21` → 满刹 `61.6 × 0.21 = 12.9 m/s² ≈ 1.32g`，含建压过程 100-0 km/h 实测 ≈30.7m（实车 30.8m）；
  - `latGrip 12.75 m/s² ≈ 1.30g`，对应实车赛道半热熔胎的过弯横向 G。
- 路肩 / 草地两档极速不是实车标称，按游戏内路面统一取值：路肩约为沥青的 90%（315 km/h），草地 33.6 m/s（与其余车辆一致）。
- `yangwang-u9x`（仰望 U9 Xtreme）按实车已公开的数据标定：
  - 极速取 2026-11 阿布扎比实测 **503.17 km/h**（FIA / 吉尼斯认证，此前 2025-09 ATP 为 496.22 km/h），
    故 `maxSpeed[0] = 139.8 m/s`（503.2 km/h），路肩按 90% 取 125.8 m/s，草地 33.6 m/s 与其余车一致；
  - 整备 `massKg 2475`；四电机合计 3000PS / 2220 kW，但官方**没有公布 0-100 / 0-200**，
    只公布了极速与纽北 6:59.157。因此沿用 SU7 Ultra 的等效折减比（≈0.69）取
    `powerKW 1540`（2220 × 0.69），并用普通版 U9（1306PS、0-100 2.36s）作参照把 `launchAccel` 定在 14.8；
  - 按这套参数积分：0-100 km/h ≈1.91s、0-200 km/h ≈3.97s、0-300 km/h ≈7.6s、0-400 km/h ≈14.4s，
    静止 400m ≈7.9s，极速 503 km/h。0-200 明显快于 SU7 Ultra（≈5.83s），符合“三电机 3000PS 级”的定位；
  - `latGrip 17.0 m/s² ≈ 1.73g`，对应云辇-X 主动悬架 + 赛道胎的过弯横向 G；
  - `brakeMult 0.22` → 满刹 `61.6 × 0.22 = 13.6 m/s² ≈ 1.38g`，含建压过程 100-0 km/h ≈29.4m
    （钛合金碳陶，官方未公布制动距离，按同级超跑推算）。
- 以上两车的 0-100 / 0-200 在游戏里都是**反标定值**（官方未公布或未给出可比口径），
  改动时要重跑一次物理积分确认没有超出合理范围。

---

## 6. 维护须知

1. **新增一辆车**：至少给 `maxSpeed`（3 档）、`latGrip`、`maxOmega`、`brakeMult`、`steerRate`；
   燃油车再加 `accelMult`，电车加 `powerKW` / `massKg` / `launchAccel`（**不要**再写 `accelMult`）。
2. **不要再加 `vtGripFactor` / `vtBrakeFactor`**：内置 AI 不吃这两个字段，加了也不会影响任何车。
3. **改了 `perf` 必须刷新缓存**：AI 弯速表按 `perf` 对象缓存（`getApexReleaseCap`、`_cruiseCornerCapCache`、
   `_superCornerCapCache`），原地改值不会自动失效 —— 调用 `refreshCarPerf(car)`（调校面板已自动调用）。
4. **改 `maxSpeed` / `accelMult` / `powerKW` 后留意服务端校验**：`server/services/lapValidation.js`
   用 `estimateStraightTimeMs()` 现场积分出直线赛道理论下限，数值极端化会连带影响成绩合法性判定。
