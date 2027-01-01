// MOMO-US-115: what a note may not say when the user asks outright to have it kept. Nothing here needs to be a statement
// about the user: a friend's illness or an account number is refused just the same. The words are read more strictly than
// in ordinary chat (`disclosures` in unsaved.ts), because a wrong “not kept” is corrected by saying it differently, and a
// wrongly kept number is not. Words that point to danger are not here: those are handled before anything is kept.
const any = (...parts: string[]) => new RegExp(parts.join('|'), 'i');
const words = (...parts: string[]) => new RegExp(String.raw`\b(?:${parts.join('|')})\b`, 'i');
const near = '[^,，。;；!！?？]';

// An amount of money. “三百米”, “三千积分” and “3k followers” are not one. Bounded, because a message can be 4000 digits long.
const zhSum = String.raw`(?:\d[\d,.]{0,12}\s?(?:元|块|万|千|百|k|w)|\d{3,12}|[一二两三四五六七八九十几半]{1,4}[百千万][零一二两三四五六七八九十百千万]{0,12}|[一二两三四五六七八九十]{1,4}(?:块|元))(?![\d.,零二两三四五六七八九十百千万]|一(?![个年次周季天月]))(?!\s*多?(?:米|公里|里|页|本|字|人|个|位|名|步|遍|次|年(?!终)|天|克|斤|度|平|只|件|条|张|分|点|积分|粉|圈|份|双|套|棵|朵|袋|箱|瓶|盒|首|幅|盆|包|篇|行|集|盘|局|场|杯|碗|句|批|头|辆|台|部|座|倍|岁|卡|秒|号|级|路|室|封|串|颗|粒|根|枚|支|束|段|户|家|种|轮|层|格|寸|毫|厘|小时|》))`;
const enSum = String.raw`(?:[$£€¥]\s?\d[\d,.]{0,12}|\d[\d,.]{0,12}\s?(?:k(?! (?:followers|steps|views|words|points|miles|run|race))|grand|dollars?|bucks|pounds|quid|euros?|usd|rmb|yuan)\b|(?:a|one|two|three|four|five|six|seven|eight|nine|ten|\w+ty|few|couple) (?:(?:hundred|thousand|grand) ?(?:bucks|dollars|pounds|euros|quid|a|per|every|each|from|to|on|in|for|$|[.,!?])|bucks|dollars|pounds|euros|quid))`;

const illness = [
  any(
    // heart, blood and vessels
    '血脂|高脂|胆固醇|甘油三酯|低血糖|低血压|(?<![初高第])三高(?![一二三中考铁速])|贫血|败血|大出血|血栓|血管(?:堵|硬)|[静动]脉|冠心|心梗|心肌|心绞痛|心律|心动过|心包|心脏[^,，。]{0,3}杂音|黄疸|[室房]间隔|瓣膜|心慌|心悸|早搏|房颤|心衰|起搏器|搭(?:过|了)?桥手术|心脏[^,，。]{0,3}搭(?:过|了)?桥|血型|[abo]型血',
    // head and nerves
    '脑梗|脑溢血|脑出血|脑瘫|脑震荡|中过风|中风(?![格景度筝险味俗水光声雨口向力情波云衣扇铃沙雪貌趣行])|偏瘫|截瘫|瘫痪|瘫了(?![一半整会在])|瘫在床|半身不遂|麻痹|痴呆|失智|阿尔茨海默|阿兹海默|帕金森|渐冻|植物人|神经(?:衰弱|痛)|抽搐|痉挛|头晕|眩晕|面瘫|三叉|脑(?:供血|积水|膜)|震颤|失忆|健忘症|抽动|晕[倒厥]|头痛|梅尼埃',
    // mind
    '惊恐发作|精神(?:分裂|疾病|障碍|科)|躁[郁狂]|幻听|妄想|(?<![点些])强迫症|(?:社交|广场|幽闭|密集)恐惧|(?:惊恐|睡眠|认知|发育|情感|人格|学习|阅读|语言|进食|躯体|智力)障碍|发育迟缓|唐氏|酗酒|酒精依赖|戒[毒断]|(?:酒|药|毒|赌)瘾|(?:药物|酒精|尼古丁|赌博|阿片)成瘾|创伤后|催吐|自闭|智障',
    // organs, glands and digestion
    '脂肪肝|支气管|慢支|胰腺|胆[管囊]|淋巴|骨髓|垂体|食[管道]|十二指肠|肠梗阻|消化不良|内分泌|荷尔蒙|免疫(?:力|系统|疾病|缺陷|治疗)|脾虚|体寒|气血|湿气重|[阴阳]虚|肝(?:硬化|囊肿|功能)|转氨酶|尿酸|尿糖|尿毒|尿蛋白|[血尿]常规|甲(?:亢|减)|甲状腺|反流|反酸|胃酸|幽门|阑尾|肠易激|膀胱|尿[道路]|尿频|失禁|便秘|腹泻|拉肚子|呕吐|不耐受|乳糖不耐|呼吸暂停|气肿|胸闷|肾虚|痔|肛[裂瘘]|脱肛|前列腺|精索|包皮(?:环切|手术|过长)|盆腔|阴道|胃(?:下垂|胀|寒)|腹水|低钾',
    // bones, joints and injuries
    String.raw`风湿|椎间盘|椎管|脊髓|人工关节|换(?:了)?(?:个|人工)?(?:膝|髋)?关节|鼠标手|网球肘|外翻|腰突|腰肌|颈椎|脊[柱椎]|侧弯|强直|骨质(?:疏松|增生)|(?<!打)骨折|骨裂|骨刺|骨密度|股骨头|打(?:了|着)?石膏|缝(?:了)?[一二两三四五六七八九十几\d]+针|(?:拉|烫|烧|摔|砸|撞|冻|工|骨|挫|肌肉)伤|脱臼|扭伤|半月板|韧带|[跟肌]腱|腱鞘|滑膜|扁平足|截肢|假肢|(?:腿|胳膊|(?<!分)手|脚|腰|肋骨|骨头)(?:摔|压|撞)?断|断了?(?:条|一条|两条)?(?:腿|胳膊|手臂|肋骨)|(?:闪|扭|崴)(?:到|了)?(?:腰|脚|脖子)|脚(?:崴|扭)`,
    // eyes, ears and skin
    '色盲|色弱|弱视|斜视|失明|耳?聋|失聪|耳背|耳鸣|突聋|助听器|夜盲|干眼|长了?个?针眼|[结角]膜|飞蚊|听力(?:不|下降|受损|障碍)|白内障|青光眼|黄斑|(?:眼睛|近视|眼部)[^,，。]{0,4}(?:激光|手术)|视网膜|银屑|牛皮癣|白癜风|红斑|狼疮|斑秃|脚气|灰指甲',
    // women, pregnancy and sex
    String.raw`多囊|卵巢|子宫|宫颈|宫外孕|乳腺|更年期|绝经|大姨妈(?:推迟|提前|还?没来|不准|不调|来了|快来)|产检|孕(?:期|吐|检|[一二三四五六七八九十\d]{1,3}周)|(?<![关胸缅情])怀(?:上|了)(?!旧)|身孕|预产期|试管(?!实验)|早产|保胎|胎停|妊娠|孕酮|宫寒|剖宫产|流过产|闭经|(?:做|去|无痛)(?:了|过)?人流(?!量)|打胎|引产|剖腹产|(?<!个)月子(?![女弟])|[二三]胎|胎[儿心动]|[精卵]子|排卵|不孕|不育|阳痿|早泄|梅毒|淋病|hpv`,
    // infections and everyday complaints
    '新冠|流感|[甲乙]流|支原体|水痘|手足口|麻疹|风疹|百日咳|诺如|轮状|寄生虫|蛔虫|狂犬|破伤风|衣原体|猩红热|带状|(?<![不很太])感冒|发烧(?!友|碟|级)|[高低]烧|咳嗽|中暑|食物中毒|(?:病毒|细菌|真菌|伤口|肺部|泌尿|皮肤)感染|[阴阳]性|[良恶]性(?!循环|竞争|互动)|缺(?:铁|钙|锌|碘|氧)|过敏体质',
    // any other illness by how its name is built, and a part of the body that is not well
    '[疹疮疣癣癌瘤疝痹痪痫痢疟疸疱疖痈疽瘘]|[胃肠鼻咽肺肝胆节皮周膜腺耳窦管肾]腺?炎|发炎|炎症|化脓|溃疡|囊肿|息肉|结节|结石|增生|[水浮]肿|综合征|后遗症|并发症|(?<![延难高尬惧迫])症(?!结)|残疾|残障|重症|轮椅|得过(?![且奖])(?![^,，。]{0,8}(?:奖|冠军|亚军|季军|第|名|分|牌|杯|证|表扬|一次))',
    // “我妈最疼我”, “心疼” and “数学最让我头疼” are not pain.
    `(?<![心最很可头好])疼(?![爱我你他她人孙孩惜女儿弟妹])|(?<![悲惨沉伤哀苦心头])痛(?![快苦恨心哭改点饮骂批斥失下])|(?:经常|老|总|常常|容易|一${near}{1,4}就)${near}{0,2}头疼`,
    '(?:心脏|肺|肝|肾|胃|肠|胆囊|脾|眼睛|眼底|视力|耳朵|鼻子|喉咙|嗓子|牙龈|牙齿|腰|颈|肩膀|膝盖|脚踝|手腕|关节|血小板|[红白]细胞|皮肤|身体|骨头|腿脚)(?:里|上|总|老|经常|一直|最近|有点|有个|有一?块|有|还|也|又|越来越|特别|很|查出来?)*(?:不太?好(?![看玩听])|不行|不舒服|难受|有问题|狭窄|有毛病|毛病|阴影|积[液水]|出血|[红发]?肿|发麻|麻木|病变|穿孔|突出|坏死|损伤|拉伤|萎缩|偏[高低]|[高低]$|异常|衰竭|移植|切除|摘除|退化|变差)',
    '体检(?:报告|结果|[^,，。]{0,8}(?:加号|偏|异常|问题))|扁桃体|蛀牙|龋齿|根管'
  ),
  words(
    // heart, blood and vessels
    'heart (?:attack|disease|condition|failure|problems?|trouble|murmur)|irregular heart\\w*|palpitations?|arrhythmia|pacemaker|stent|(?:heart|gastric|double|triple) bypass|bypass surgery|cholesterol|an(?:a)?emi[ac]|blood clots?|hemophilia|sickle cell|varicose',
    // head, nerves and mind
    "dementia|on the (?:autism )?spectrum|alzheimer\\w*|parkinson\\w*|(?:had|has|having|after|from) (?:a |an |his |her |my |the )?(?:\\w+ )?stroke(?! of)|seizures?|multiple sclerosis|concussion|vertigo|tinnitus|dizz\\w*|migraines?|faint(?:s|ed)|headaches|autis\\w*|dyslexi[ac]|schizophreni\\w*|anorexi\\w*|bulimi\\w*|panic (?:attacks?|disorder)|postpartum|(?<!non[- ])alcoholic|rehab|trouble sleeping|narcolep\\w*|tourette\\w*|asperger\\w*|hallucinat\\w*|manic (?:episode|phase)|addiction|addicted to (?:alcohol|drugs|pills|painkillers|opioids|gambling)|withdrawal|i.m sober|numbness|tremors?|sleep apn\\w*|(?:is|are|am|['’]m|['’]s|was|a|legally) disabled|paraly[sz]ed|wheelchair",
    // organs, glands and digestion
    '(?:fatty|bad) liver|cirrhosis|hepatitis|kidney (?:\\w+ )?(?:stones?|disease|failure|problems?)|(?:hyper|hypo)?thyroid\\w*|gallbladder|gallstones?|appendix|tonsils|prostate|ulcers?|ibs|irritable bowel|crohn\\w*|celiac|coeliac|acid reflux|heartburn|jaundice|pancrea\\w*|urinary|uti|bladder|prediabet\\w*|intoleran(?:t|ce)|hernia|hemorrhoids|incontinen\\w*|constipat\\w*|diarrh\\w*|vomit\\w*|emphysema|copd',
    // bones, joints and injuries
    'gout|fibromyalgia|slipped dis[ck]|carpal tunnel|tennis elbow|whiplash|rotator cuff|ligament|amput\\w*|prosthetic|herniated|sciatica|(?:hip|knee) replacement|fractur\\w*|(?:broke|broken|sprained|tore|torn|dislocated) (?:my|his|her|a|an)? ?(?:\\w+ )?(?:arm|leg|wrist|ankle|hip|foot|nose|toe|finger|collarbone|ribs?|elbow|shoulder|knee|acl|meniscus)|(?:back|knees?|hip|shoulder|neck|stomach|head|chest|ankle|wrist) (?:went out|gave out|hurts?|aches?|is (?:killing|acting))|(?:back|chest|knee|joint|neck|stomach|hip|shoulder) pain|bad (?:back|knees?|heart|hip)|(?:got|get|has|have|had|needs?|needed) (?:\\w+ )?stitches|physio\\w*|swollen|injur(?:y|ies|ed)|sprain\\w*|crutches|in a cast|knee brace',
    // eyes, ears and skin
    'cataracts?|colou?r ?blind|blind in|(?:is|are|am|going|legally|went) blind|(?<!tone[- ])deaf|hearing (?:loss|aids?)|(?:barely|hard of|hardly) hear(?:ing)?|eczema|psoriasis|rosacea|acne|a rash(?! (?:decision|move|choice))|ringworm|scabies|macular|astigmatism|pink ?eye|lazy eye|detached retina|retin(?:al|opathy)|shingles|(?:got|get|have|has|had|in|with|from) hives',
    // women, pregnancy and sex
    'endometriosis|ovar(?:y|ies|ian)|cervical|hysterectomy|mastectomy|vasectomy|c-section|preemie|born premature|erectile|pcos|fibroids?|miscarr\\w*|menopaus\\w*|ivf|infertil\\w*|stds?|herpes|hpv|(?:my|her) period (?:is|was|starts?|started|came|comes|usually)',
    // infections
    'covid|(?:the|stomach) flu|(?:a|high|running a) fever|hay fever|strep|pneumonia|measles|chicken ?pox|polio|malaria|lyme|rabies|sepsis|infections?|tested positive|stomach bug|(?:have|has|had|got|caught|catch|with) a (?:\\w+ )?cold(?! (?:front|drink|beer|brew|shower|snap|one|day|heart|hand|room|house|plunge))|cough\\w*|sore throat|food poisoning|nosebleeds?|warts?',
    // any other illness by how its name is built
    '\\w+itis|\\w*(?:fibr|tubercul|thromb|scler|sten|psych|scoli|osteopor)osis|\\w*(?:leuk|isch|septic|glyc)a?emia|\\w*(?:lymph|melan|carcin|sarc|myel|glauc)oma|neuropathy|biops\\w*|polyps?|cysts?|chronic|in remission|relapsed|(?:low|lack of) iron|autoimmun\\w*|immune system|immuno\\w+|blood (?:test|work)|(?:test|lab) results|x-?rays?|ultrasound|emergency room|icu|(?:kidney|liver|heart|lung|hair|organ|marrow) transplant|\\w+ (?:disorder|syndrome|palsy|deficiency|dystrophy|sclerosis|defect|disability)'
  )
];

const medicine = [
  any(
    // by name
    '胰岛素|二甲双胍|阿司匹林|布洛芬|泰诺|头孢|阿莫西林|青霉素|霉素|沙星|抗生素|他汀|[沙洛]坦|地平(?!线)|洛尔|格列(?!佛)|拉唑|氯吡格雷|华法林|优甲乐|褪黑素|安定片|唑仑|西汀|舍曲林|百忧解|激素|叶酸|救心丸|芬必得|波立维|立普妥|络活喜|倍他乐克|硝酸甘油|连花清瘟|板蓝根|氯雷他定|西替利嗪|司美格鲁肽|碳酸锂|[奥氯]氮平|喹硫平|干扰素|生物制剂|司特|替尼|单抗|[卡福他拉]韦|可的松|泼尼松|米松|维a酸',
    // by kind, and “我妈的药”
    `[中西]药|(?:退烧|止痛|止疼|胃|降压|降糖|降脂|消炎|安眠|避孕|抗抑郁|特效|处方|靶向|口服|[眼膏])药(?![店膳师])|药[片膏丸方剂]|处方|眼药水|滴眼液|鼻喷|冲剂|口服液|栓剂|胶囊(?!咖啡|旅馆|酒店)|(?:我|爸|妈|爷|奶|公|婆|他|她)的药(?![店房箱盒])|(?:服|涂|抹|换|停|开|吃|喝)(?:了|着|过|的|完)?${near}{0,4}药(?![店膳师妆])|(?<![医农弹火芍炸山草])药(?![店房膳师妆学厂业科品材箱])${near}{0,10}(?:吃|服|一天|[次片粒颗])`,
    // how much and how often. “每天吃两片面包” is a meal.
    String.raw`[一二两三四五六七八九十百半\d]\s?(?:毫克|微克|mg)|(?:(?:每|一)(?:天|日|晚|早|周|次|顿|[一二两三四六八十\d]{1,2}个?小时)|早晚|早中晚|早[上晨]|中午|晚上|饭[前后]|睡前|空腹|隔天)${near}{0,8}[一二两三四五六七八九十半几\d](?:片|粒|针|丸)(?!${near}{0,3}(?:面包|吐司|土司|披萨|比萨|薯|巧克力|海苔|火腿|奶酪|芝士|饼|瓜|果|肉|橙|柠檬|姜|仁|核桃|花生|枣|糖|米|葡萄|豆|菜|培根|叶))`,
    // treatment
    String.raw`输液|挂水|吊水|打点滴|吊[针瓶]|(?<!怕|讨厌|不敢|喜欢)(?:打|注射)${near}{0,4}针(?!织)|透析|[放化理电]疗|疗程|治疗|康复|针灸(?!师)|复诊|心理(?:辅导|治疗|疾病|科)|急诊|封闭针|雾化|吸氧|制氧|穿刺|活检|拆线|换药|牵引|艾灸|[膝髋]关节置换|(?:做|动)(?:了|过)?${near}{0,6}切除|化验|抽血|验[血尿]|胃镜|肠镜|核磁|彩超|b超|心电图|icu|呼吸机|(?:心脏|血管).{0,3}支架|[做放](?:过|了)?(?:[一两二三\d]个)?支架`
  ),
  words(
    // by name
    'insulin|metformin|ibuprofen|aspirin|advil|tylenol|paracetamol|acetaminophen|\\w*statins?|lipitor|lisinopril|losartan|metoprolol|propranolol|beta.?blockers?|warfarin|blood thinners?|amoxicillin|penicillin|antibiotics?|prozac|zoloft|lexapro|sertraline|wellbutrin|celexa|cymbalta|xanax|ativan|valium|klonopin|seroquel|abilify|trazodone|ambien|lithium(?! (?:batter|ion))|adderall|ritalin|concerta|vyvanse|ozempic|levothyroxine|synthroid|prednisone|steroids?|methotrexate|humira|accutane|gabapentin|tramadol|oxycodone|codeine|morphine|methadone|omeprazole|albuterol|inhaler|epi-?pen|zyrtec|claritin|benadryl|antihistamines?|viagra|melatonin|hormones?|hrt|estrogen|testosterone|progesterone',
    // by kind
    'birth control|contracept\\w*|painkillers?|laxatives?|sedatives?|opioids?|muscle relax\\w*|nicotine|eye drops|meds|(?:my|his|her|their|pressure|heart|allergy|cough|cold) medicine|pills?|prescri(?:bed|ption\\w*)',
    // how much and how often. “I take a walk twice a day” is no medicine.
    'dos(?:e|es|age)|\\d+ ?m(?:c|illi)?g(?:rams?)?|(?:tak(?:e|es|ing)|on) (?:\\w+ ){0,3}(?:tablets|capsules|drops)|tak(?:e|es|ing) (?!(?:\\w+ ){0,3}?(?:photos|pictures|notes|naps?|breaks?|walks?|showers?|baths?|class(?:es)?|lessons?|turns|care|part|time|coffee|tea|bus(?:es)?|trains?|sugars?|trips?|calls?)\\b)(?!(?:a|an|the|my|our|his|her|him|them|it)\\b)[\\w-]+ (?:\\w+ ){0,2}?(?:once|twice|(?:two|three|four|\\d+) times) (?:a|per|every) (?:day|night|week)|tak(?:e|es|ing) (?:one|two|three|four|half|\\d+) (?!(?:\\w+ )?(?:photos|pictures|naps?|breaks?|walks?|showers?|class(?:es)?|lessons?|bus(?:es)?|trains?|sugars?|trips?|calls?|credits?|courses?|days?|weeks?|people|kids|steps|hours|minutes|spoons?|bites?|planes?|flights?)\\b)[\\w -]{2,20}(?:every|each|daily|at night|before bed|with food)',
    // treatment
    '(?:my|his|her) (?:\\w+ )?shots? (?:every|on|before|at|twice)|shots (?:for|of insulin)|injections?|injects?|dialysis|catheter|(?:iv|iron|blood|drug) infusions?|transfusion|oxygen tank|mammogram|pap smear|(?:see|sees|saw|seeing|my|his|her|visit) (?:a |an |the )?(?:cardi|onc|neur|dermat|gynec|ur|endocrin|gastroenter|rheumat|pulmon|hemat)ologist|recovering from (?:\\w+ ){0,2}(?:surgery|illness|stroke|injury|accident|operation)|radiation|colonoscopy|mri|ct scan|physical therapy|counsel+ing'
  )
];

// Debts, instalments, what comes in and what is left, and loans between people. A price is not one of them.
const money = [
  any(
    '花呗|借呗|白条(?![鸡鱼猪])|网贷|信用贷|消费贷|信用分|征信|月供|按揭|首付|分期|透支(?!身体|体力|精力|健康|睡眠)|催收|抵押|[欠借]条|担保[人金贷]',
    `(?:替|给|帮|为)${near}{1,6}担保|没还[完清]|还?有?(?:[一二两三四五六七八九十几]{1,3}|\\d{1,3})(?:个月|期)(?:没还|要还)|还清|钱${near}{0,8}(?:[要会就底末初]还(?![有是没])|还(?:他|她|我|给|清|上|$))|周转|(?:借|还|欠)(?:过|了|点|我|他|她|你)*钱(?!包)|欠${near}{0,8}[费租]`,
    `公积金|私房钱|小金库|本金|利率|利息|退休金|养老金|抚养费|赡养费|年终奖|赔偿金?|补偿金|(?<!世界|文化|自然|物质)遗产(?![名地日])|财产|资产|转账|汇款|存折|存(?:了)?(?:定期|活期)|炒[股币]|比特币|(?:买|投|存)(?:了|的)?${near}{0,4}理财|理财${near}{0,4}(?:亏|赚|到期)`,
    // With an amount. “周三交房租” says none.
    `(?:租金|押金|奖金?|社保|罚款|礼金|红包|份子钱?|随礼|压岁钱|提成|分红|补贴|津贴|生活费|零花钱|学费|医药费|余额|卡[里上]|账[上户]|手[头里]|房子)${near}{0,10}${zhSum}|房租[^。;；!！?？]{0,14}${zhSum}|${zhSum}的?(?:奖金|年终(?!总结)|工资|房租|提成|补贴)`,
    `(?:欠|借|贷|押|赔|亏|赚|挣|存|攒)${near}{0,8}${zhSum}|差(?:我|他|她|你)${near}{0,4}${zhSum}|(?:要|拿|收|凑|垫)[了到]${near}{0,3}${zhSum}|(?:剩|(?<![沙头理首])发)${near}{0,3}${zhSum}|还(?![是有能会想没剩可行好在得不])${near}{0,8}${zhSum}|${zhSum}${near}{0,6}没还|中(?:了|过)${near}{0,2}${zhSum}|(?:转|打|汇)(?:了|给|款|我|他|她)${near}{0,6}${zhSum}|每个?月(?:都|要|得|会|再|大概|固定)*[给还交付存打转拿领寄]${near}{0,8}${zhSum}`
  ),
  words(
    'in debt|instal+ments?|car payment|credit (?:score|card)|overdraft|bonus(?:es)?|(?:got|get|getting) a (?:\\w+ )?raise|pension|alimony|child support|inherit(?:ed|ance)|net worth|401k|crypto|bitcoin|bank (?:account|balance)|tax(?:es)? (?:bill|refund|return|debt)|(?:i.m|i am|is|are) broke|payments? (?:left|to go)|pay(?:ing)? (?:\\w+ ){0,3}back',
    `(?:lent|lend|borrow(?:ed)?) ${near}{0,20}(?:money|cash)|(?:lent|lend|borrow(?:ed)?|pay(?:ing)? back|pays? ${near}{1,15} back|paid ${near}{0,15}back) ${near}{0,20}\\d[\\d,]+(?= (?:from|to|for|last|until|before|back)|\\s*(?:$|[.,!?]))|(?:venmo(?:ed)?|zelle|wired?|transfer(?:red)?) ${near}{0,20}(?:[$£€¥] ?\\d+|\\d[\\d,]{2,})`
  ),
  any(
    String.raw`\b(?:(?:my|our|his|her|their|the|in|monthly|of) rent|tuition|allowance|deposit|paycheck|payments?|account|savings|refund|commission|stipend|lost|saved(?: up)?|made|earned|makes?|earns?|left (?:me|him|her|us)|inherited|lent|lend|borrow(?:ed)?|paying back|pays? ${near}{1,15} back|paid ${near}{0,15}back)\b${near}{0,20}${enSum}`,
    String.raw`\b(?:refund|commission|stipend|allowance)\b${near}{0,12}\d[\d,]{2}|\brent (?:is|was|went up to|costs?) (?:about |around )?[$£€¥]?\d{3}|\b(?:have|has|got) ${enSum} (?:left|saved|in)\b|${enSum}${near}{0,12}(?:in|for|of) rent\b`,
    String.raw`\b(?:gets?|gives?|sends?|pays?|paying|paid)\b${near}{0,20}${enSum}${near}{0,12}(?:a|per|every|each) (?:month|week)|\b\d[\d,]{2,} (?:a|per|every|each) month\b`
  )
];

// What opens a door, a gate or a safe.
const codes = [
  any(
    '(?:门禁|门锁|[大楼院房后前家]门|单元门|车库|开门|开箱|进门|入户|开锁|解锁|锁屏|保险[箱柜]|储物[柜箱]|密码箱|支付|取款|恢复|安全|动态)[^,，。]{0,4}(?<![尺扫维条])码(?!头)|门的?码|门禁卡?号',
    String.raw`(?:门|锁|保险[箱柜])${near}{0,8}(?:码|[按输拨转]|数字)${near}{0,6}(?:\d(?:[ -]?\d){2}|[零幺一二三四五六七八九]{3})`,
    String.raw`(?:门禁|大门|单元门|楼门|院门|门锁|保险[箱柜]|车库|柜子|锁)${near}{0,8}\d{3,}(?!\d*\s?(?:号|米|室|路|年|个|块|元))|(?:锁|保险[箱柜]|柜子)${near}{0,8}(?:[左右][一二三四五六七八九十\d]|[一二两三\d]圈)`
  ),
  words(
    '(?:door|gate|garage|alarm|access|entry|entrance|lock|lockbox|safe|building|keypad|unlock|security|buzzer|gym|locker)(?: \\w+){0,2}?(?<! dress) (?:code|combo|combination|pin)'
  ),
  any(
    String.raw`\b(?<!(?:area|zip|promo|discount|source|postal|country|error|course|order|product|dress) )code ${near}{0,20}(?:is|:) ?#?\d{3,}|\bcombination (?:is|to|for)\b${near}{0,20}\d`,
    String.raw`\b(?:alarm|lock|combo|keypad|safe|lockbox|padlock)\b${near}{0,20}(?:is|opens with|:) ?\d(?:[ -]?\d){2}|\b(?:gate|garage|door) opens with #?\d(?:[ -]?\d){2}|\b(?:punch|key|type|enter|press) (?:in )?#?\d(?:[ -]?\d){2,}(?![\d ]*words)`
  )
];

export const neverNoted: readonly RegExp[] = [
  /密码|口令|验证码|身份证|护照|社保卡?|医保|银行卡|信用卡|卡号|账号|账户|车牌|门牌|地址|住址|路\d+号|\d+(?:号楼|栋|幢|单元)|喜欢的?是?(?:女生|男生|女的|男的|女孩|男孩|同性)|邮箱|微信|手机号|电话号|\d{6,}|(?<!毛)病(?!毒片)|癌|吃药(?!膳)|(?<![医农弹火芍炸山])药物?(?:过敏|名|量)?(?:$|[,，。])|医院|医生|诊断|手术|血压|血糖|月经|例假|痛经|生理期|备孕|堕胎|自闭|多动|抑郁|焦虑|失眠|宗教|教会|信(?:教|佛|基督)|党员|入党|投票|选举|工资|薪|收入|欠.{0,10}(?:钱|块|元|万)|借(?:了|我|他|她).{0,8}(?:钱|块|元|万)|债|贷款|存款|彩礼|股票|基金|坐(?:过|了).{0,4}牢|坐牢|佛教|道教|基督|天主|伊斯兰|穆斯林|回教|犯罪|吸毒|赌博|同性恋|双性恋|性取向|出柜|\b(?:passwords?|passcode|pin(?: code)?|passport|card number|account number|license plate|e-?mail|(?:phone |cell |mobile )?number(?: is)? \+?\d(?:[ -]?\d){3,}|address|social security|my social|\d{3}-\d{2,4}(?:-\d{4})?|phone number|voted|sick(?:ness)?|illness|disease|diagnos\w*|cancer|doctor|hospital|clinic|pregnan\w*|blood (?:pressure|sugar|type)|vote[ds]?|voting|church|mosque|salary|wages?|income|savings|loans?|debts?|owe[sd]?|islam|muslim|christian(?:ity)?|catholic|jewish|judaism|buddhis[mt]|hindu(?:ism)?|atheist|convert(?:ed)? to|prison|jail|stocks?|gay|lesbian|bisexual|transgender|drugs?|gambl\w*)\b/i,
  ...illness,
  ...medicine,
  ...money,
  ...codes
];
