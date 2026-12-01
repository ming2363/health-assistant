"""中式菜品库：解析 HowToCook 菜谱「计算」一节的原料和用量，加上 cn_dishes_extra.txt 的经验配方，
用公共食物库的原料数据算出每道菜每 100 克的营养。由 build.py 调用，不单独运行。

口径：原料按可食部分计；干的主食按做熟后的增重折算重量；按烹调方式乘出成率（炒 0.85、炖烧 0.8、粥 0.75、汤 1.0 等）；
没写用量的调料按常见用量补，炒菜没写油的按主料 5% 补油，汤没写水的按固体 2 倍补水，这些都标记为经验值。
"""
import re,pathlib,json,sys,collections
CN={'零':0,'一':1,'两':2,'二':2,'三':3,'四':4,'五':5,'六':6,'七':7,'八':8,'九':9,'十':10,'半':0.5,'几':3}
def cnum(s):
    s=s.strip()
    if s in CN: return CN[s]
    if s.startswith('十') and len(s)==2: return 10+CN.get(s[1],0)
    if len(s)==2 and s[1]=='十': return CN.get(s[0],1)*10
    if len(s)==2 and s[0] in CN and s[1] in CN: return (CN[s[0]]+CN[s[1]])/2  # 两三个、三四个
    return None
NUM=r'(\d+/\d+|\d+(?:\.\d+)?|[½¼¾]|[零一两二三四五六七八九十半几]{1,2})'
RANGE=NUM+r'(?:\s*[-~～到至]\s*'+NUM+r')?'
def val(a,b):
    def f(x):
        if '/' in x: a_,b_=x.split('/'); return float(a_)/float(b_) if float(b_) else None
        if x in '½¼¾': return {'½':0.5,'¼':0.25,'¾':0.75}[x]
        return float(x) if re.match(r'\d',x) else cnum(x)
    x=f(a); y=f(b) if b else None
    if x is None: return None
    return (x+y)/2 if y is not None else x
def sections(t):
    m=re.search(r'^##\s*计算(.*?)(?=^##\s)',t,re.S|re.M)
    return m.group(1) if m else ''
def lines(sec):
    optional=False
    for raw in sec.splitlines():
        s=raw.strip()
        if not s: continue
        if re.match(r'^[-*]\s*$',s): continue
        head=re.sub(r'[*#：:\s]','',s)
        if not re.match(r'^[-*]\s',s) and not re.match(r'^\d+\.\s',s):
            optional = ('可选' in head) or ('装饰' in head and len(head)<10)
            continue
        if re.match(r'^[-*]\s*(\*\*)?[^\d]{0,8}(可选|选配)',s) and len(s)<16: optional=True; continue
        if re.match(r'^[-*]\s*(必须|必备|主料|辅料|调料|进阶|基础|腌|酱汁|米饭|面)[^=：:\d]{0,8}$',s.replace('*','')): optional=False; continue
        yield s, optional
def split(s):
    s=re.sub(r'^[-*]\s*','',s).replace('**','').replace('`','')
    m=re.match(r'^((?:约)?\s*[\d½][\d./\s~～-]*\s*(?:g|克|ml|毫升|kg|个|根|瓣|片|颗|只|勺|汤匙|茶匙|枚|块|把))\s*(.+)$',s)
    if m and not re.search(r'[=＝:：]',s): return m.group(2).strip(),m.group(1).strip()  # 用量写在前面：「20-30g 牛肉末」
    m=re.match(r'(.+?)\s*[=＝:：]\s*(.+)$',s)
    if m: return m.group(1).strip(),m.group(2).strip()
    m=re.match(r'(.+?)\s+((?:约|大约|大概)?\s*[\d零一两二三四五六七八九十半几适少按依根看].*)$',s) or re.match(r'(.+?)((?:约|大约|大概)?\d.*)$',s)
    if m: return m.group(1).strip(),m.group(2).strip()
    return s.strip(),''
UNIT_W={'g':1,'克':1,'kg':1000,'公斤':1000,'千克':1000,'斤':500}
UNIT_V={'ml':1,'毫升':1,'l':1000,'升':1000,'汤匙':15,'大勺':15,'大汤匙':15,'勺':12,'茶匙':5,'小勺':5,'小匙':5,'杯':240}
COUNT=['枚','叶','段','朵','个','根','瓣','片','颗','粒','只','张','块','把','支','头','条','棵','朵','碗','节','串','盒','袋','包','罐','瓶','小把','小片','小块','整个']
# 计数单位的单个重量（克），按原料名关键词匹配，先长后短
PER_UNIT=[('生蚝',15),('红枣',10),('排骨',30),('肥牛',15),('方便面',100),('泡面',100),('快熟面',100),('火腿肠',50),('火腿',50),('培根',15),('菠菜叶',5),('生菜',15),('粉丝',50),('莲藕',200),('酸奶',200),('内脂豆腐',350),('内酯豆腐',350),('咸鸭蛋',65),('啤酒',500),('螺丝椒',30),('干红椒',1),('尖椒',30),('鱼头',800),('吐司',35),('鹌鹑蛋',10),('鸡蛋',50),('鸭蛋',65),('咸蛋',60),('皮蛋',60),('蛋',50),('土豆',200),('马铃薯',200),('番茄',180),('西红柿',180),('洋葱',200),('小米辣',3),('小米椒',3),('二荆条',8),('干辣椒',1),('辣椒',30),('青椒',100),('菜椒',150),('甜椒',150),('彩椒',150),('灯笼椒',100),
 ('八角',1),('香叶',0.3),('桂皮',3),('草果',3),('大蒜',50),('蒜',4),('生姜',20),('姜',5),('大葱',150),('小葱',8),('香葱',8),('葱',10),('黄瓜',200),('胡萝卜',150),('红萝卜',150),('白萝卜',600),('茄子',250),('西葫芦',300),('玉米',250),('苹果',200),('梨',220),('香蕉',120),('柠檬',100),('橙',200),
 ('鸡腿',150),('手枪腿',350),('火枪腿',500),('鸡翅',40),('鸡爪',35),('猪蹄',400),('馒头',100),('千张',30),('豆腐',300),('香肠',50),('午餐肉',340),('虾',15),('整鸡',1200),('鸡',1000),('鱼',600),('白菜',1000),('娃娃菜',250),('生菜',300),('西兰花',300),('花菜',400),('菜花',400),('包菜',1000),('卷心菜',1000),('芹菜',40),('香菜',5),('莴笋',400),('山药',300),('红薯',250),('南瓜',1500),('冬瓜',2000),('丝瓜',250),('苦瓜',250),('青菜',30),('油菜',30),('菠菜',20),('杏鲍菇',80),('香菇',20),('金针菇',150),('木耳',3),('面饼',60),('饼',60),('吐司',35),('面包',60),('年糕',150),('米饭',200),('饭',200),('碗',250)]
DENS=[('油',0.92),('蜂蜜',1.4),('酱油',1.15),('生抽',1.15),('老抽',1.2),('蚝油',1.25),('醋',1.0),('糖',0.85),('盐',1.2),('淀粉',0.6),('面粉',0.55)]
def per_unit(name):
    for k,w in PER_UNIT:
        if k in name: return w
    return None
def dens(name):
    for k,d in DENS:
        if k in name: return d
    return 1.0
DEFAULT=[('油',10),('盐',2),('糖',5),('生抽',5),('老抽',3),('酱油',5),('醋',5),('蚝油',5),('料酒',10),('葱',5),('姜',5),('蒜',5),('香菜',3),('芝麻',3),('胡椒',1),('辣椒',3),('花椒',1),('淀粉',5)]
def default(name):
    for k,w in DEFAULT:
        if k in name: return w
    return None
PAIR=re.compile(RANGE+r'\s*(kg|公斤|千克|g|克|斤|ml|毫升|l|升|大汤匙|汤匙|大勺|小勺|小匙|茶匙|勺|杯|'+'|'.join(sorted(COUNT,key=len,reverse=True))+r')',re.I)
def grams(name, amount):
    """返回 (克数, 方式)；方式 weight/volume/count/default；无法确定返回 (None, 原因)"""
    a=re.sub(r'(份数|人数|兔肉斤数|斤数)\s*[*xX×]\s*','',amount)
    a=re.sub(r'\s*[*xX×]\s*(份数|人数)','',a)
    pairs=[(val(m.group(1),m.group(2)),m.group(3).lower()) for m in PAIR.finditer(a)]
    pairs=[(v,u) for v,u in pairs if v is not None]
    cons=re.search(r'消耗\s*(?:约)?\s*'+NUM+r'\s*(g|克|ml|毫升)',a)
    if cons: return val(cons.group(1),None)*(dens(name) if cons.group(2) in('ml','毫升') else 1),'consumed'
    for v,u in pairs:
        if u in UNIT_W: return v*UNIT_W[u],'weight'
    for v,u in pairs:
        if u in UNIT_V: return v*UNIT_V[u]*dens(name),'volume'
    for v,u in pairs:
        w=per_unit(name)
        if w: return v*w,'count'
    if re.search(r'适量|少许|少量|适当|随意|个人口味|一点|少|依口味|按口味|根据口味',a) or not a:
        d=default(name)
        if d: return d,'default'
    m=re.match(r'^\s*(?:约|大约)?\s*'+RANGE+r'\s*$',a)
    if m and per_unit(name): return val(m.group(1),m.group(2))*per_unit(name),'count'
    return None,'unparsed'
WATER=('水','清水','开水','热水','冷水','温水','冰水','凉水','纯净水','矿泉水','沸水','冰块')
def clean(name):
    n=re.sub(r'[\U0001F300-\U0001FAFF\u2600-\u27BF]','',name)
    n=re.sub(r'[（(].*?[)）]','',n)
    n=re.split(r'[，,]',n)[0]
    n=re.sub(r'(的家庭用量为|的用量为|用量为|的数量|的量|量)$','',n.strip())
    n=re.split(r'[/、]|或者|或',n)[0]
    n=re.sub(r'^(新鲜|鲜|干净的|大块|小块|整块)','',n)
    return n.strip(' *·:：').strip()
def parse_recipe(path):
    t=path.read_text(encoding='utf-8')
    out=[]
    for s,opt in lines(sections(t)):
        if opt: continue
        n,a=split(s)
        n=clean(n)
        if not n or len(n)>14: continue
        g,how=grams(n,a)
        if g is None:  # 用量写在名字里：「鸡蛋两个」「两个鸡蛋」「1 盒内脂豆腐」
            m=PAIR.search(n)
            if m:
                rest=(n[:m.start()]+n[m.end():]).strip(' 的约')
                if rest:
                    g2,how2=grams(rest,n[m.start():m.end()])
                    if g2 is not None: n,g,how=rest,g2,how2
        out.append({'name':n,'amount':a[:60],'grams':None if g is None else round(g,1),'how':how})
    return out

CAT={'meat_dish':'荤菜','vegetable_dish':'素菜','aquatic':'水产','soup':'汤与粥','staple':'主食','breakfast':'早餐','dessert':'甜品','drink':'饮品'}
SKIP_CAT={'condiment','semi-finished','template'}
SEASON={'zero','water','us_sr:170931','tw_fda:P0400301','jp_mext:17007','tw_fda:P0800301','tw_fda:P1004201','tw_fda:P1002601','tw_fda:P1003901','tw_fda:R4700601','tw_fda:R4701401','jp_mext:17036','jp_mext:17015','tw_fda:P0600701','jp_mext:16013','jp_mext:17138','jp_mext:16025','jp_mext:03003','jp_mext:03009','jp_mext:03001','cn_fct6:022103','cn_fct6:192007','cn_fct6:192017','jp_mext:17006','cn_fct6:191007','cn_fct6:044101','cn_fct6:047301','cn_fct6:044205','cn_fct6:044206','cn_fct6:045317','cn_fct6:043108','cn_fct6:072016'}
OILS={'cn_fct6:192007','cn_fct6:192017','cn_fct6:191007','jp_mext:17006'}
DEF_UNPARSED={'cn_fct6:192007':10,'zero':2,'jp_mext:17007':5,'jp_mext:03003':5,'jp_mext:17138':10,'cn_fct6:022103':5,'tw_fda:P0800301':5}
def lookup(name,rules):
    best=None
    for r in rules:
        for k in r['keywords']:
            if k.lower() in name.lower() and (best is None or len(k)>best[0]): best=(len(k),r)
    return best[1] if best else None
def yield_of(name,cat):
    if re.search('粥',name): return 0.75
    if cat in('soup','drink','dessert') or re.search('汤|羹|饮|茶',name): return 1.0
    if re.search('炖|焖|红烧|烧|卤|煲|酱|焗',name): return 0.8
    if re.search('炸|煎|烤|烙',name): return 0.8
    if re.search('炒|爆|煸|熘|干锅',name): return 0.85
    if re.search('蒸|煮|拌|凉|白灼|涮',name): return 0.95
    return 0.9
def servings(text):
    m=re.search(r'(?:够|供)\s*'+RANGE+r'\s*(?:个)?人',text) or re.search(RANGE+r'\s*人(?:食用|份|量)',text)
    if m: return val(m.group(1),m.group(2))
    return None
def compute(name, cat, items, sec, foods, rules, explicit=False):
    """items: [{'name','amount','grams','how'}]；返回 (结果, 丢弃原因)"""
    has_water_line=any((lookup(i['name'],rules) or {}).get('food')=='water' and i['grams'] for i in items)
    soupish=(explicit and has_water_line) or cat in('soup','drink') or bool(re.search('汤|粥|羹|饮|茶',name))
    tot_w=0;nut={'kcal':0,'protein':0,'fat':0,'carb':0};unmapped=0;parts=[];estimated=False;oil_capped=False
    rows=[]
    for it in items:
        r=lookup(it['name'],rules); g=it['grams']
        if r is None:
            if g: unmapped+=g
            rows.append((it,None,g)); continue
        if g is None:
            dflt=DEF_UNPARSED.get(r['food'])
            if dflt is None and r['food'] in SEASON: continue
            if dflt is None: return None,f"主料没有用量：{it['name']}"
            g=dflt; estimated=True
        if it['how']=='default': estimated=True
        rows.append((it,r,g))
    dough=any(r and r['food'] in('cn_fct6:011201x','tw_fda:A0520401') for it,r,g in rows)
    others=sum(g for it,r,g in rows if r and r['food'] not in OILS and r['food']!='water' and g)
    for it,r,g in rows:
        if r is None or not g: continue
        fid=r['food']
        if fid=='water' and not (soupish or dough): continue
        if fid in OILS and g>60 and it['how']!='consumed':  # 炸东西的油按吸油量算，写明消耗量的除外
            g=max(15,0.08*others); oil_capped=True; estimated=True
        g*=r.get('factor',1)
        if fid in('zero','water'):
            tot_w+=g; parts.append([it['name'],round(g)]); continue
        f=foods[fid]
        e=r.get('edible') or f.get('ediblePct') or 100
        ge=g*e/100
        wm=1 if (soupish or dough) else r.get('cooked',1)  # 干的主食做熟后吸水增重；汤粥和面团已计入水
        tot_w+=ge*wm
        for k in nut: nut[k]+=f[k]*ge/100
        parts.append([it['name'],round(ge)])
    main=sum(g for it,r,g in rows if r and r['food'] not in SEASON and g)
    has_oil=any(r and r['food'] in OILS|{'cn_fct6:105004','cn_fct6:191007'} and g for it,r,g in rows)
    if not has_oil and cat in('meat_dish','vegetable_dish','aquatic','staple','breakfast') and re.search('炒|烧|焖|煎|炸|熬|干锅|爆|煸|三鲜|炖|烤',name) and not re.search('蒸|凉拌|白灼|水煮蛋',name):
        og=max(10,0.05*main); f=foods['cn_fct6:192007']; tot_w+=og; estimated=True
        for k in nut: nut[k]+=f[k]*og/100
        parts.append(['食用油（按常见用量补）',round(og)])
    water_w=sum(g for it,r,g in rows if r and r['food']=='water' and g)
    if soupish and cat!='drink' and water_w==0:
        add=2*tot_w; tot_w+=add; estimated=True; parts.append(['水（按常见用量补）',round(add)])
    n2=name.replace('鱼香','').replace('猪油','')
    miss=[k for k,pre in NEED.items() if k in n2 and not any(r and r['food'].startswith(pre) and g for it,r,g in rows)]
    if miss: return None,f'菜名里的主料没对上：{miss[0]}'
    if unmapped and unmapped/(unmapped+tot_w+1e-9)>0.1: return None,f'未对上的原料占比高 {round(unmapped)}g'
    if tot_w<80 or (main<50 and cat not in('drink','dessert')): return None,f'可计入重量过少 {round(tot_w)}g'
    y=yield_of(name,cat); cooked=tot_w*y
    per={k:v/cooked*100 for k,v in nut.items()}
    if per['kcal']<5: return None,'热量过低，多为原料用量没写全的饮品'
    if explicit: portions=[{'label':'一份','grams':round(cooked)}]
    else:
        s=servings(sec)
        portions=[{'label':'一人份','grams':round(cooked/s)}] if s and 80<=cooked/s<=1500 else []
    return {'name':name,'category':CAT.get(cat,cat),'per':per,'portions':portions,'recipe':{'ingredients':parts[:14],'yield':y,'estimated':estimated or explicit,'oilCapped':oil_capped}},None

NEED={'牛肉':'cn_fct6:082','牛腩':'cn_fct6:082','牛柳':'cn_fct6:082','羊':'cn_fct6:083','猪':'cn_fct6:081','排骨':'cn_fct6:081','鸭':'cn_fct6:092','鱼':'cn_fct6:121','虾':'cn_fct6:122','蟹':'cn_fct6:123','豆腐':'cn_fct6:031','鸡丁':'cn_fct6:091','鸡腿':'cn_fct6:091','鸡翅':'cn_fct6:091','鸡爪':'cn_fct6:091'}
CAT_KEY={v:k for k,v in CAT.items()}

def build_dishes(root, foods, rules, extra_path=None):
    out=[];dropped=[]
    for p in sorted((root/'dishes').rglob('*.md')):
        cat=p.relative_to(root/'dishes').parts[0]
        if cat in SKIP_CAT: continue
        name=re.sub(r'(的做法|做法)$','',p.stem).strip()
        items=parse_recipe(p)
        if not items: dropped.append((name,'无原料')); continue
        res,why=compute(name,cat,items,sections(p.read_text(encoding='utf-8')),foods,rules)
        if why: dropped.append((name,why)); continue
        res['recipe']['source']='HowToCook/'+str(p.relative_to(root)); res['aliases']=[]
        out.append(res)
    have={x['name'] for x in out}
    if extra_path:
        for line in open(extra_path,encoding='utf-8'):
            line=line.strip()
            if not line or line.startswith('#'): continue
            name,catzh,alias,ings=line.split('|')
            if name in have: continue
            items=[]
            for part in ings.split(','):
                n,g=part.rsplit(' ',1); items.append({'name':n.strip(),'amount':g+'g','grams':float(g),'how':'weight'})
            res,why=compute(name,CAT_KEY.get(catzh,catzh),items,'',foods,rules,explicit=True)
            if why: dropped.append((name+'（经验配方）',why)); continue
            res['recipe']['source']='经验配方'; res['aliases']=[a for a in alias.split(';') if a]
            out.append(res)
    return out,dropped
