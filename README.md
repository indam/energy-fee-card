# Energy Fee Card

用于 Home Assistant 的能源费用卡片，以统一界面展示电费与燃气费的用量、费用、阶梯档位与历史对比。界面跟随主题的深浅配色。

本项目为非官方实现，与国家电网公司、杭州天然气有限公司无隶属或授权关系。

## 功能

| 视图 | 内容 |
| :-- | :-- |
| 概览 | 本月费用与用量、较上月及去年同期、阶梯进度、上月与本年汇总 |
| 日历 | 按月查看每日用量或费用，支持选择月份与左右滑动 |
| 30 天 | 每日用量或费用，悬停或点选查看明细 |
| 12 个月 | 月度柱状图，叠加去年与前年参考曲线 |

电力数据另行显示尖、峰、平、谷的构成。

## 界面效果

![概览](./imgs/overview.png)
![日历](./imgs/calender.png)
![过去30天](./imgs/last30.png)
![过去一年](./imgs/lastyear.png)

## 数据来源

卡片不采集数据，仅读取 Home Assistant 中已有的实体与统计。目前仅验证以下两个组件：

| 能源 | 组件 |
| :-- | :-- |
| 电力 | [tiejiang29/state_grid](https://github.com/tiejiang29/state_grid) 、[xiaoshi930/state_grid_info](https://github.com/xiaoshi930/state_grid_info) |
| 燃气 | [sunfang1cn/hass-hangzhou-ranqi](https://github.com/sunfang1cn/hass-hangzhou-ranqi) |

其他数据来源请按下述接口自行适配。

### 电力数据接口

`entity` 所指实体须包含以下属性：

- `daylist`：`day`、`dayEleNum`、`dayEleCost`、`dayTPq`、`dayPPq`、`dayNPq`、`dayVPq`
- `monthlist`：`month`、`monthEleNum`、`monthEleCost`、`monthTPq`、`monthPPq`、`monthNPq`、`monthVPq`
- `计费标准`（可选）：`计费标准`、`当前年阶梯档`、`年阶梯累计用电量`、`年阶梯第2档起始电量`、`年阶梯第3档起始电量`。月阶梯时字段名中的“年”为“月”。

### 燃气数据接口

- 长期统计：`hangzhou_ranqi:usage_<户号>`、`hangzhou_ranqi:cost_<户号>`
- 集成 `hangzhou_ranqi` 的传感器，按 `translation_key` 识别：`data_date`、`last_bill_amount`（`bills` 属性）、`tier_used`、`price`（`tier` 属性）、`current_reading`

适配其他来源时，修改 `energy-fee-card.js` 中的 `electricityData` 或 `gasData` 函数，使其返回 `{ days, months, tier, est }`。

## 安装

要求：Home Assistant，以及上述数据组件之一。燃气功能需启用 `recorder`。

### HACS

1. 在 HACS 中添加本仓库为自定义仓库，类别选择“仪表盘”（Dashboard）。
2. 下载后刷新浏览器。

### 手动

1. 将 `energy-fee-card.js` 复制到 `config/www/`。
2. 在“设置 > 仪表盘 > 资源”中添加 `/local/energy-fee-card.js`，类型为 JavaScript 模块（菜单中无“资源”时，先开启高级模式）。
3. 刷新浏览器缓存。更新文件后递增资源地址的版本参数，如 `?v=2`。

## 配置

在仪表盘中添加“手动”卡片。

电费：

```yaml
type: custom:energy-fee-card
kind: electricity
entity: sensor.state_grid_XXXXXXXX
```

燃气费：

```yaml
type: custom:energy-fee-card
kind: gas
```

| 参数 | 适用 | 说明 |
| :-- | :-- | :-- |
| `kind` | 全部 | `electricity` 或 `gas`，必填 |
| `entity` | 电 | 数据实体，必填 |
| `title` | 全部 | 默认“电费”或“燃气费” |
| `account` | 气 | 户号，多户号时指定 |
| `device_id` | 气 | 多户号时与 `account` 一并指定 |

## 计算说明与限制

- 同期对比取本月 1 日至最新数据日的相同日期范围，数据不全时不显示。
- 燃气历史月份缺少完整每日数据时，账单按抄表区间天数分摊，界面标注“账单分摊”。
- 燃气阶梯界限固定为 276 与 1280 立方米（杭州居民），未处理一户多人口增量。
- 往年曲线的长度取决于数据源保存的历史。

## 配色

可在样式中修改 `--efc-blue`、`--efc-teal`、`--efc-amber`、`--efc-coral`、`--efc-wine`。由低到高依次使用蓝、青、琥珀、珊瑚色表示分时电价与阶梯档位。

## 许可证

Apache License 2.0。
