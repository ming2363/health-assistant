import { pageUser } from "@/lib/server/auth";
import { Shell } from "@/components/Shell";

// 内容按 foodlib/README.md「来源与授权」表
const SOURCES: Array<[string, string, string]> = [
  ["中国食物成分表标准版（第 6 版）", "社区整理版（GitHub Sanotsu/china-food-composition-data）· 「能量和食物一般营养成分」部分 · 1,635 条", "仓库未声明授权，原书有版权；仅限个人使用，不得商用"],
  ["台湾食品营养成分资料集", "台湾卫生福利部食品药物管理署 · data.gov.tw 8543 · 2,160 条", "政府资料开放授权条款第 1 版，需注明出处"],
  ["新加坡常见餐食营养成分", "Foods 2021, 10(7):1659《Energy Content and Nutrient Profiles of Frequently Consumed Meals in Singapore》· 45 道 · 中文名称为本项目所译", "CC BY 4.0，需注明出处"],
  ["美国 FoodData Central · FNDDS", "美国农业部 · 2021–2023 · 5,430 条", "CC0（公有领域）"],
  ["美国 FoodData Central · SR Legacy", "美国农业部 · 2018 · 7,785 条", "CC0（公有领域）"],
  ["美国 FoodData Central · Foundation Foods", "美国农业部 · 2025-12 · 366 条", "CC0（公有领域）"],
  ["日本食品标准成分表", "日本文部科学省 · 八订增补 2023 年 · 2,537 条", "可自由使用，需注明「日本食品標準成分表（八訂）増補2023年から引用」"],
  ["英国 Composition of Foods Integrated Dataset", "英国 McCance and Widdowson's · 2021 · 2,853 条", "Open Government Licence v3.0，需注明出处"],
  ["澳大利亚食物成分数据库", "澳大利亚新西兰食品标准局 · Release 3 · 1,588 条", "需注明出处（FSANZ 版权页）"],
  ["中式菜品库", "开源菜谱 HowToCook 284 道 + 本项目整理 62 道 · 346 条", "菜谱来自开源项目 HowToCook，营养按原料数据计算；HowToCook 为 Unlicense（公有领域），数值随所用原料数据的授权"],
];

export default async function SourcesPage() {
  await pageUser("/me/sources");
  return (
    <Shell active="me" title="数据来源">
      <div className="wrap">
        <section>
          <div className="sec-h"><h2>食物库数据来源</h2><span className="meta">共 24,745 条</span></div>
          <div className="group">
            {SOURCES.map(([name, org, license]) => (
              <div className="row" key={name} style={{ alignItems: "flex-start" }}>
                <div className="body" style={{ display: "block" }}>
                  <div className="title" style={{ display: "block" }}>{name}</div>
                  <div className="sub" style={{ display: "block" }}>{org}</div>
                  <div className="sub" style={{ display: "block" }}>{license}</div>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </Shell>
  );
}
