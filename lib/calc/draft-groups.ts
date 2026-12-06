// 问答草稿分组：名称与颜色，服务端步骤文案与前端卡片共用
export const DRAFT_GROUPS = {
  weight: { name: "体重历史", color: "var(--tint)" },
  sleep: { name: "睡眠", color: "var(--teal)" },
  bp: { name: "血压", color: "var(--red)" },
  glucose: { name: "血糖", color: "var(--purple)" },
  waist: { name: "腰围", color: "var(--indigo)" },
  water: { name: "喝水", color: "var(--green)" },
  workout: { name: "运动", color: "var(--orange)" },
} as const;
