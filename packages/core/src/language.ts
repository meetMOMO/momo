// A reply language is a per-turn decision, never an account or region setting.
export type ReplyLanguage = 'zh-CN' | 'en';
const request =
  /(?:^|[。！？!?.,，;；\n])\s*(?:(?:(?:(?:请|麻烦|可以|能否|能不能)\s*)?用(英文|英语|简体中文|中文|汉语)(?:(?:跟|和)?我?(?:回答|回复|说|交流|聊)))|(?:(?:(?:please|can you|could you|would you)(?:\s+please)?\s*)?(?:reply|respond|answer|speak)\s+in\s+(english|(?:simplified )?chinese)\b))[。！!.,，?？:：\s]*/iu;

// Remove only a standalone language request for matching direct questions. The
// original message is still used for screening, storage, generation and facts.
export function questionText(input: string) {
  return input.trim().replace(request, ' ').trim();
}
function signal(input: string): ReplyLanguage | undefined {
  // A quote ends the search for an earlier one, so many that never close do not make this slow for everybody else.
  const text = input
    .normalize('NFKC')
    .replace(/```[\s\S]*?```|`[^`\n]+`|https?:\/\/\S+|“[^“”]*”|「[^「」]*」|"[^"\n]*"/gu, ' ')
    .trim();
  const match = text.match(request);
  if (match) return /^(?:英语|英文|english)$/i.test(match[1] ?? match[2]!) ? 'en' : 'zh-CN';
  if (/^(?:ok(?:ay)?|hmm+|uh|嗯+|哦+|好|好吧)[\p{P}\s]*$/iu.test(text)) return;
  const han = text.match(/\p{Script=Han}/gu)?.length ?? 0;
  const words = text.match(/\b[a-z]+(?:['’][a-z]+)?\b/gi) ?? [];
  const englishCue =
    /\b(?:i|i'm|im|my|me|you|your|we|they|hello|hi|hey|thanks?|please|what|how|can|could|like|love|enjoy|want|need|reply|answer|today|now|finally|got|home|continue|help|why|bye|goodbye|suicidal)\b/i.test(
      text
    );
  // A short English greeting or first-person clause can lead a mixed turn.
  // A long Chinese sentence containing one English word usually asks for a
  // Chinese reply, such as a translation or an explanation.
  const chineseDominant = han >= 3 && han >= words.length * 3 && words.length <= 2;
  if (chineseDominant && !/^(?:hello|hi|hey|thanks?|bye|goodbye)\b/i.test(text)) return 'zh-CN';
  if (englishCue && words.length) return 'en';
  if (han && (han >= words.length || words.length < 3)) return 'zh-CN';
  if (
    words.length >= 2 ||
    /^(?:hi|hello|thanks|yes|no|continue|help|hey|why|bye|goodbye|suicidal)[\p{P}\s]*$/iu.test(text)
  )
    return 'en';
}

export function replyLanguage(input: string, recent: readonly { input: string }[] = []): ReplyLanguage {
  const current = signal(input);
  if (current) return current;
  // Caller supplies only the contiguous, authorized tail of this conversation.
  for (let i = recent.length - 1; i >= 0; i--) {
    const prior = signal(recent[i]!.input);
    if (prior) return prior;
  }
  return 'zh-CN';
}

// People type a space inside Chinese words, where it means nothing. A whole run of them is looked at once: two rules that
// look for the character behind a run start anew at every space of it, and a message of nothing but spaces takes for ever.
export const withoutGaps = (text: string) =>
  text.replace(/\s+/g, (gap: string, at: number) => {
    const end = at + gap.length;
    const inside =
      /\p{Script=Han}$/u.test(text.slice(Math.max(0, at - 2), at)) || /^\p{Script=Han}/u.test(text.slice(end, end + 2));
    return inside ? '' : gap;
  });

// What is left once every character at the end that fits `part` is gone. /[。!]+$/ would start again at each of them when
// something else follows, and take for ever on a long row in the middle.
export function withoutEnd(text: string, part: RegExp) {
  let end = text.length;
  while (end > 0 && part.test(text[end - 1]!)) end--;
  return text.slice(0, end);
}

// The rules are written in simplified characters. Each pair is a traditional one and what the rules know it as. One
// character stays one character, so a position in the result is the same position in the message.
const pairs =
  '萬万與与醜丑專专業业東东丟丢兩两嚴严喪丧個个箇个豐丰臨临為为爲为舉举麼么麽么義义樂乐喬乔習习鄉乡書书買买瞭了爭争於于虧亏雲云亞亚跤交產产産产喨亮親亲億亿僅仅從从侖仑崙仑倉仓祂他儀仪們们價价倣仿眾众衆众優优夥伙會会傘伞偉伟傳传傷伤體体餘余彿佛妳你姪侄俠侠侶侣側侧倆俩藉借債债傾倾償偿儲储兒儿剋克尅克黨党蘭兰関关關关興兴俱具茲兹養养內内冊册寫写軍军農农鼕冬馮冯沖冲衝冲決决況况凍冻凈净淨净準准涼凉減减湊凑幾几鳳凤凱凯齣出擊击劃划劉刘則则剛刚創创刪删別别彆别颳刮製制劑剂鬀剃剝剥劇剧賸剩勸劝辦办務务動动勵励勁劲勞劳懃勤區区醫医昇升陞升華华單单賣卖盧卢臥卧卻却廠厂廳厅曆历歷历厲厉壓压厭厌釐厘廚厨縣县參参雙双發发髮发變变疊叠隻只檯台臺台颱台葉叶號号嘆叹歎叹喫吃弔吊後后嚮向曏向呂吕嗎吗聽听啓启啟启吳吴獃呆嘔呕唄呗員员週周嚨咙齩咬鹹咸嚥咽閧哄鬨哄噠哒喲哟嘮唠喚唤囉啰餵喂噴喷嘍喽囑嘱廻回迴回團团糰团園园睏困圍围國国圖图圓圆聖圣場场壞坏塊块堅坚墜坠墊垫墮堕壯壮聲声處处備备復复複复夠够頭头誇夸夾夹奮奋奬奖獎奖奧奥妝妆粧妆婦妇媽妈姊姐姍姗薑姜孃娘嬸婶孫孙學学寧宁寶宝實实寵宠審审宮宫醼宴傢家寬宽賓宾對对尋寻導导壽寿將将爾尔嘗尝嚐尝儘尽盡尽侷局跼局層层屬属歲岁崗岗嵐岚島岛巖岩幣币佈布帥帅師师帳帐帶带幫帮乾干幹干並并併并倖幸廣广莊庄慶庆牀床庫库應应廟庙龐庞廢废開开異异張张彎弯彈弹強强歸归噹当當当錄录録录彞彝綵彩徹彻徵征徑径悳德憶忆誌志憂忧懮忧唸念懷怀態态總总戀恋惡恶惱恼悅悦懸悬驚惊懼惧慘惨憊惫慣惯願愿戲戏慼戚戶户搧扇纔才紮扎託托釦扣執执擴扩掃扫揚扬擾扰摺折撫抚拋抛摳抠搶抢護护報报擔担擬拟擁拥攔拦擰拧撥拨擇择掛挂罣挂攣挛撓挠擋挡掙挣擠挤摀捂綑捆撈捞損损撿捡換换據据搥捶擱搁攜携攝摄擺摆攤摊撐撑擼撸攢攒敵敌數数齋斋闘斗鬥斗鬭斗斷断無无舊旧時时暱昵曬晒曉晓暈晕暉晖暫暂闇暗麯曲術术機机殺杀雜杂權权桿杆條条來来楊杨盃杯傑杰鬆松闆板極极菓果棗枣櫃柜檸柠梔栀標标棧栈棟栋樹树樣样覈核檔档橋桥樑梁夢梦檢检樓楼欖榄櫻樱歡欢歐欧欵款殘残慇殷毀毁燬毁畢毕氣气匯汇彙汇漢汉汙污湯汤瀋沈溝沟沒没洩泄註注瀉泻潑泼澤泽潔洁灑洒淺浅澆浇測测瀏浏塗涂濤涛潤润淵渊漬渍漸渐漁渔溫温遊游溼湿濕湿潰溃滾滚滿满濾滤濱滨潛潜瀾澜燈灯靈灵竈灶燦灿燉炖點点煉炼鍊炼煩烦燒烧燙烫熱热銲焊燜焖燻熏愛爱爺爷牽牵狀状猶犹獨独狹狭獄狱貍狸豬猪貓猫獻献翫玩環环現现瓏珑毬球瑯琅瑤瑶電电畫画癤疖療疗瘧疟瘍疡瘡疮皰疱癥症癰痈痙痉瘓痪癇痫癡痴瘺瘘瘻瘘癱瘫癮瘾癬癣癲癫鹽盐監监蓋盖盤盘眞真瞇眯著着睜睁礦矿碼码硏研碩硕確确礙碍禮礼禱祷離离俬私禿秃種种祕秘積积稱称稅税穌稣穩稳窩窝竇窦競竞筆笔箏筝籌筹簽签籤签簡简籃篮類类糧粮蹧糟係系繫系緊紧纍累糾纠紅红約约級级紀纪純纯綱纲紙纸綫线線线練练組组細细織织終终紹绍經经綁绑結结繞绕繪绘給给絡络絕绝絶绝絞绞統统繼继績绩緒绪續续綽绰繩绳維维綜综綠绿緑绿緬缅緩缓編编緣缘縫缝纏缠縮缩繳缴網网羅罗罰罚罷罢羣群聶聂聾聋職职聯联聰聪肅肃腸肠膚肤腎肾腫肿脹胀膽胆勝胜衚胡鬍胡膠胶脈脉臟脏髒脏腦脑膿脓腳脚脫脱臉脸醃腌膩腻緻致捨舍艷艳豔艳藝艺節节蘆芦蕓芸蘇苏蘋苹範范薦荐盪荡蕩荡葷荤葯药藥药蓮莲獲获穫获螢萤營营蕭萧薩萨蔣蒋懞蒙藍蓝藷薯慮虑虛虚蟲虫雖虽蝦虾銜衔補补錶表裝装見见觀观規规視视覽览覺觉觸触計计訂订認认討讨讓让訓训議议訊讯記记講讲許许論论設设訪访訣诀証证證证評评識识訴诉診诊詞词譯译試试詩诗誠诚話话誕诞詢询該该語语誤误說说説说誦诵誒诶請请諸诸諾诺讀读課课誰谁調调談谈謀谋謂谓謝谢謙谦謹谨譚谭譜谱榖谷穀谷荳豆貝贝負负財财敗败賬账貨货質质販贩貧贫購购貫贯貼贴貴贵貸贷費费賀贺賈贾資资賭赌賠赔賴赖贅赘賺赚賽赛贍赡趙赵趕赶蹤踪軀躯車车軌轨軒轩轉转輪轮軟软輕轻載载較较輔辅輛辆輩辈輝辉輯辑輸输辭辞邊边達达過过運运還还這这進进遠远連连遲迟跡迹蹟迹適适選选遞递遺遗鄧邓郵邮鄒邹鄰邻鬱郁鄭郑痠酸埰采採采釋释裏里裡里針针釘钉釣钓鈣钙鍾钟鐘钟鋼钢鈎钩鉤钩鈕钮錢钱鉀钾鐵铁鈴铃銘铭剷铲鏟铲銀银舖铺鋪铺鏈链銷销鎖锁鋰锂鍋锅鋒锋鋅锌錯错鍵键鋸锯鍛锻鎮镇鏡镜長长門门閃闪閉闭問问闖闯閑闲閒闲間间悶闷鬧闹閨闺聞闻閱阅閲阅閻阎闌阑隊队陽阳陰阴陣阵際际陸陆陳陈險险隨随隱隐難难霧雾黴霉靜静麵面韋韦韌韧韓韩韻韵頁页頂顶項项順顺須须鬚须顧顾頓顿預预領领頸颈頻频穎颖顆颗題题顏颜顔颜額额顫颤風风飄飘飛飞飪饪飯饭飲饮餃饺餅饼餓饿館馆餽馈饋馈馬马駝驼駕驾罵骂駡骂駱骆驗验騎骑騙骗驟骤髖髋魚鱼魯鲁鮮鲜鯨鲸鳥鸟雞鸡鷄鸡鳴鸣鴨鸭鴻鸿鵝鹅鵡鹉鵬鹏鶴鹤鸚鹦麥麦蔴麻黃黄齊齐齒齿齡龄齦龈齲龋龍龙龔龚龜龟亂乱偽伪僞伪兇凶厠厕嗆呛嚇吓塵尘墻墙尷尴屍尸崑昆廁厕廂厢慾欲憑凭懶懒戰战捲卷搆构棄弃構构欄栏淚泪滅灭漿浆澱淀灘滩爐炉爛烂牆墙瑣琐瘋疯禍祸窮穷紗纱綉绣縊缢縱纵繡绣羨羡蒐搜蔥葱薈荟蘿萝蝸蜗螞蚂蟻蚁詐诈諷讽謠谣謡谣責责賤贱躍跃醬酱階阶響响顯显飽饱饞馋騷骚祇只噁恶鄲郸滄沧晉晋烏乌遼辽倫伦彥彦錫锡錦锦嶺岭綏绥遷迁麗丽蕪芜銅铜廈厦鷹鹰贛赣饒饶濟济煙烟濰潍峽峡駐驻荊荆岡冈婁娄欽钦貢贡瀘泸綿绵壩坝納纳隴陇衛卫瑪玛灤滦驊骅樺桦琿珲訥讷稜棱獅狮甌瓯廬庐萊莱棲栖榮荣鞏巩滎荥漣涟橫横瓊琼崍崃閬阆鎣蓥勻匀騰腾祿禄彌弥灣湾檳槟邁迈峴岘紐纽劍剑磯矶陝陕撾挝臘腊';
const simple = new Map(pairs.match(/../gu)!.map(([from, to]) => [from, to]));
export const simplified = (text: string) => text.replace(/\p{Script=Han}/gu, char => simple.get(char) ?? char);
