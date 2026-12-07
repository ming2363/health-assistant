// 问答草稿分组：名称与颜色，服务端步骤文案与前端卡片共用
export const DRAFT_GROUPS = {
  weight: { name: "体重历史", color: "var(--tint)" },
  sleep: { name: "睡眠", color: "var(--teal)" },
  bp: { name: "血压", color: "var(--red)" },
  glucose: { name: "血糖", color: "var(--purple)" },
  waist: { name: "腰围", color: "var(--indigo)" },
  water: { name: "喝水", color: "var(--green)" },
  workout: { name: "运动", color: "var(--orange)" },
  activity: { name: "日常活动", color: "var(--blue)" },
  body: { name: "身体成分", color: "var(--yellow)" },
} as const;

// 多指标分组的字段顺序与中文标签（与数据页一致），卡片按行内实际存在的字段渲染
export const MULTI_FIELDS: Record<string, Array<[string, string, string]>> = {
  sleep: [["totalMin", "睡眠时长", "分钟"], ["score", "睡眠得分", "分"], ["bedTime", "入睡", ""], ["wakeTime", "起床", ""], ["deepMin", "深睡", "分钟"], ["lightMin", "浅睡", "分钟"], ["remMin", "快速眼动", "分钟"], ["awakeCount", "清醒次数", "次"], ["awakeMin", "清醒时长", "分钟"], ["efficiencyPct", "睡眠效率", "%"], ["avgHr", "平均心率", "次/分"], ["avgSpo2", "平均血氧", "%"], ["avgResp", "平均呼吸", "次/分"]],
  activity: [["steps", "步数", "步"], ["activeKcal", "活动消耗", "千卡"], ["distanceKm", "距离", "公里"], ["exerciseMin", "锻炼时长", "分钟"], ["restingHr", "静息心率", "次/分"], ["avgHr", "平均心率", "次/分"], ["avgSpo2", "平均血氧", "%"], ["avgStress", "平均压力", ""]],
  body: [["weightKg", "体重", "公斤"], ["bmi", "BMI", ""], ["bodyFatPct", "体脂率", "%"], ["bodyScore", "身体得分", "分"], ["muscleKg", "肌肉量", "公斤"], ["skeletalMuscleKg", "骨骼肌量", "公斤"], ["fatFreeKg", "去脂体重", "公斤"], ["fatKg", "脂肪量", "公斤"], ["waterKg", "体水分量", "公斤"], ["proteinKg", "蛋白质量", "公斤"], ["muscleRatePct", "肌肉率", "%"], ["waterPct", "身体水分", "%"], ["proteinPct", "蛋白质率", "%"], ["boneKg", "骨盐量", "公斤"], ["bonePct", "骨盐率", "%"], ["visceralFat", "内脏脂肪等级", ""], ["bmrKcal", "基础代谢", "千卡"], ["waistHipRatio", "推测腰臀比", ""], ["bodyAge", "身体年龄", "岁"], ["heartRate", "心率", "次/分"]],
};
