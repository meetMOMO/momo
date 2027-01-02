// A reply language is a per-turn decision, never an account or region setting.
export type ReplyLanguage = 'zh-CN' | 'en';
const request =
  /(?:^|[。！？!?.,，;；\n])\s*(?:(?:(?:(?:请|麻烦|可以|能否|能不能)\s*)?用(英文|英语|简体中文|中文|汉语)(?:(?:跟|和)?我?(?:回答|回复|说|交流|聊)))|(?:(?:(?:please|can you|could you|would you)(?:\s+please)?\s*)?(?:reply|respond|answer|speak)\s+in\s+(english|(?:simplified )?chinese)\b))[。！!.,，?？:：\s]*/iu;

// Remove only a standalone language request for matching direct questions. The
// original message is still used for screening, storage, generation and facts.
export function questionText(input: string) {
  const text = input.trim();
  const found = request.exec(simplified(text));
  return found ? `${text.slice(0, found.index)} ${text.slice(found.index + found[0].length)}`.trim() : text;
}
function signal(input: string): ReplyLanguage | undefined {
  // A quote ends the search for an earlier one, so many that never close do not make this slow for everybody else.
  const text = simplified(input.normalize('NFKC'))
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
  // “今天 meeting 开得我 so tired 明天还要早起” is Chinese with English words in it, however many. A Chinese word has about two
  // characters. A message that opens with an English sentence stays English: “I live in 杭州市西湖区”.
  const opensInEnglish =
    /^(?:i|i['’]?(?:m|ve|d|ll)|my|we|please|can|could|would|how|why|when|where|what(?! the\b))\s+[a-z'’]+\s+[a-z]/i;
  if (han >= 6 && han > words.length * 2 && !opensInEnglish.test(text)) return 'zh-CN';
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
  '萬万與与醜丑專专業业東东丟丢兩两嚴严喪丧個个箇个豐丰臨临為为爲为舉举麼么麽么義义樂乐喬乔習习鄉乡書书買买瞭了爭争於于虧亏雲云亞亚產产産产喨亮親亲億亿僅仅從从侖仑崙仑倉仓祂他儀仪們们價价倣仿眾众衆众優优夥伙會会傘伞偉伟傳传傷伤體体餘余彿佛妳你姪侄俠侠侶侣側侧倆俩藉借債债傾倾償偿儲储兒儿剋克尅克黨党蘭兰関关關关興兴茲兹養养內内冊册寫写軍军農农鼕冬馮冯沖冲衝冲決决況况凍冻凈净淨净準准涼凉減减湊凑幾几鳳凤凱凯齣出擊击劃划劉刘則则剛刚創创刪删別别彆别颳刮製制劑剂鬀剃剝剥劇剧賸剩勸劝辦办務务動动勵励勁劲勞劳懃勤區区醫医華华單单賣卖盧卢臥卧卻却廠厂廳厅曆历歷历厲厉壓压厭厌釐厘廚厨縣县參参雙双發发髮发變变疊叠隻只檯台臺台颱台葉叶號号嘆叹歎叹喫吃弔吊後后嚮向曏向呂吕嗎吗聽听啓启啟启吳吴獃呆嘔呕唄呗員员週周嚨咙齩咬鹹咸嚥咽閧哄鬨哄噠哒喲哟嘮唠喚唤囉啰餵喂噴喷嘍喽囑嘱廻回迴回團团糰团園园睏困圍围國国圖图圓圆聖圣場场壞坏塊块堅坚墜坠墊垫墮堕壯壮聲声處处備备復复複复夠够頭头誇夸夾夹奮奋奬奖獎奖奧奥妝妆粧妆婦妇媽妈姊姐姍姗薑姜孃娘嬸婶孫孙學学寧宁寶宝實实寵宠審审宮宫醼宴傢家寬宽賓宾對对尋寻導导壽寿將将爾尔嘗尝嚐尝儘尽盡尽侷局跼局層层屬属歲岁崗岗嵐岚島岛巖岩幣币佈布帥帅師师帳账帶带幫帮乾干幹干並并併并倖幸廣广莊庄慶庆牀床庫库應应廟庙龐庞廢废開开異异張张彎弯彈弹強强歸归噹当當当錄录録录彞彝綵彩徹彻徵征徑径悳德憶忆憂忧懮忧唸念懷怀態态總总戀恋惡恶惱恼悅悦懸悬驚惊懼惧慘惨憊惫慣惯願愿戲戏慼戚戶户搧扇纔才紮扎託托釦扣執执擴扩掃扫揚扬擾扰摺折撫抚拋抛摳抠搶抢護护報报擔担擬拟擁拥攔拦擰拧撥拨擇择掛挂罣挂攣挛撓挠擋挡掙挣擠挤摀捂綑捆撈捞損损撿捡換换據据搥捶擱搁攜携攝摄擺摆攤摊撐撑擼撸攢攒敵敌數数齋斋闘斗鬥斗鬭斗斷断無无舊旧時时暱昵曬晒曉晓暈晕暉晖暫暂闇暗麯曲術术機机殺杀雜杂權权桿杆條条來来楊杨盃杯傑杰鬆松闆板極极菓果棗枣櫃柜檸柠梔栀標标棧栈棟栋樹树樣样覈核檔档橋桥樑梁夢梦檢检樓楼欖榄櫻樱歡欢歐欧欵款殘残慇殷毀毁燬毁畢毕氣气匯汇彙汇漢汉汙污湯汤瀋沈溝沟沒没洩泄註注瀉泻潑泼澤泽潔洁灑洒淺浅澆浇測测瀏浏塗涂濤涛潤润淵渊漬渍漸渐漁渔溫温遊游溼湿濕湿潰溃滾滚滿满濾滤濱滨潛潜瀾澜燈灯靈灵竈灶燦灿燉炖點点煉炼鍊炼煩烦燒烧燙烫熱热銲焊燜焖燻熏愛爱爺爷牽牵狀状猶犹獨独狹狭獄狱貍狸豬猪貓猫獻献翫玩環环現现瓏珑毬球瑯琅瑤瑶電电畫画癤疖療疗瘧疟瘍疡瘡疮皰疱癥症癰痈痙痉瘓痪癇痫癡痴瘺瘘瘻瘘癱瘫癮瘾癬癣癲癫鹽盐監监蓋盖盤盘眞真瞇眯著着睜睁礦矿碼码硏研碩硕確确礙碍禮礼禱祷離离俬私禿秃種种祕秘積积稱称稅税穌稣穩稳窩窝竇窦競竞筆笔箏筝籌筹簽签籤签簡简籃篮類类糧粮蹧糟係系繫系緊紧纍累糾纠紅红約约級级紀纪純纯綱纲紙纸綫线線线練练組组細细織织終终紹绍經经綁绑結结繞绕繪绘給给絡络絕绝絶绝絞绞統统繼继績绩緒绪續续綽绰繩绳維维綜综綠绿緑绿緬缅緩缓編编緣缘縫缝纏缠縮缩繳缴網网羅罗罰罚罷罢羣群聶聂聾聋職职聯联聰聪肅肃腸肠膚肤腎肾腫肿脹胀膽胆勝胜衚胡鬍胡膠胶脈脉臟脏髒脏腦脑膿脓腳脚脫脱臉脸醃腌膩腻緻致捨舍艷艳豔艳藝艺節节蘆芦蕓芸蘇苏蘋苹範范薦荐盪荡蕩荡葷荤葯药藥药蓮莲獲获穫获螢萤營营蕭萧薩萨蔣蒋懞蒙藍蓝藷薯慮虑虛虚蟲虫雖虽蝦虾銜衔補补錶表裝装見见觀观規规視视覽览覺觉觸触計计訂订認认討讨讓让訓训議议訊讯記记講讲許许論论設设訪访訣诀証证證证評评識识訴诉診诊詞词譯译試试詩诗誠诚話话誕诞詢询該该語语誤误說说説说誦诵誒诶請请諸诸諾诺讀读課课誰谁調调談谈謀谋謂谓謝谢謙谦謹谨譚谭譜谱榖谷穀谷荳豆貝贝負负財财敗败賬账貨货質质販贩貧贫購购貫贯貼贴貴贵貸贷費费賀贺賈贾資资賭赌賠赔賴赖贅赘賺赚賽赛贍赡趙赵趕赶蹤踪軀躯車车軌轨軒轩轉转輪轮軟软輕轻載载較较輔辅輛辆輩辈輝辉輯辑輸输辭辞邊边達达過过運运還还這这進进遠远連连遲迟跡迹蹟迹適适選选遞递遺遗鄧邓郵邮鄒邹鄰邻鬱郁鄭郑痠酸埰采採采釋释裏里裡里針针釘钉釣钓鈣钙鍾钟鐘钟鋼钢鈎钩鉤钩鈕钮錢钱鉀钾鐵铁鈴铃銘铭剷铲鏟铲銀银舖铺鋪铺鏈链銷销鎖锁鋰锂鍋锅鋒锋鋅锌錯错鍵键鋸锯鍛锻鎮镇鏡镜長长門门閃闪閉闭問问闖闯閑闲閒闲間间悶闷鬧闹閨闺聞闻閱阅閲阅閻阎闌阑隊队陽阳陰阴陣阵際际陸陆陳陈險险隨随隱隐難难霧雾黴霉靜静麵面韋韦韌韧韓韩韻韵頁页頂顶項项順顺須须鬚须顧顾頓顿預预領领頸颈頻频穎颖顆颗題题顏颜顔颜額额顫颤風风飄飘飛飞飪饪飯饭飲饮餃饺餅饼餓饿館馆餽馈饋馈馬马駝驼駕驾罵骂駡骂駱骆驗验騎骑騙骗驟骤髖髋魚鱼魯鲁鮮鲜鯨鲸鳥鸟雞鸡鷄鸡鳴鸣鴨鸭鴻鸿鵝鹅鵡鹉鵬鹏鶴鹤鸚鹦麥麦蔴麻黃黄齊齐齒齿齡龄齦龈齲龋龍龙龔龚龜龟亂乱偽伪僞伪兇凶厠厕嗆呛嚇吓塵尘墻墙尷尴屍尸崑昆廁厕廂厢慾欲憑凭懶懒戰战捲卷搆构棄弃構构欄栏淚泪滅灭漿浆澱淀灘滩爐炉爛烂牆墙瑣琐瘋疯禍祸窮穷紗纱綉绣縊缢縱纵繡绣羨羡蒐搜蔥葱薈荟蘿萝蝸蜗螞蚂蟻蚁詐诈諷讽謠谣謡谣責责賤贱躍跃醬酱階阶響响顯显飽饱饞馋騷骚祇只噁恶鄲郸滄沧晉晋烏乌遼辽倫伦彥彦錫锡錦锦嶺岭綏绥遷迁麗丽蕪芜銅铜廈厦鷹鹰贛赣饒饶濟济煙烟濰潍峽峡駐驻荊荆岡冈婁娄欽钦貢贡瀘泸綿绵壩坝納纳隴陇衛卫瑪玛灤滦驊骅樺桦琿珲訥讷稜棱獅狮甌瓯廬庐萊莱棲栖榮荣鞏巩滎荥漣涟橫横瓊琼崍崃閬阆鎣蓥勻匀騰腾祿禄彌弥灣湾檳槟邁迈峴岘紐纽劍剑磯矶陝陕撾挝臘腊氾泛亙亘汎泛佇伫佔占兌兑吶呐囪囱沍冱災灾協协卹恤屆届歿殁秈籼羋芈軋轧兗兖剎刹奐奂姦奸恆恒柵栅洶汹紂纣紉纫紇纥紆纡訃讣貞贞閂闩倀伥娛娱恥耻挾挟涇泾浹浃狽狈畝亩砲炮紡纺紋纹紕纰紜纭紛纷脅胁芻刍訐讦訌讧訕讪訖讫豈岂軔轫釗钊釙钋陘陉飢饥偵侦啞哑堊垩屜屉崢峥徠徕悽凄悵怅捫扪掄抡敘叙斬斩晝昼勗勖梟枭氫氢淒凄淪沦猙狰絆绊絃弦紼绋絀绌紳绅紲绁紱绂缽钵脣唇莢荚莖茎莧苋袞衮覓觅訝讶訟讼訛讹貪贪軛轭逕迳釵钗釧钏釩钒頃顷鹵卤傖伧剴剀勛勋堯尧堝埚壺壶媧娲幀帧幃帏廄厩愜惬惻恻揀拣揮挥殼壳氬氩湧涌渦涡渾浑渙涣琺珐盜盗硯砚稈秆筍笋絨绒絲丝絢绚絰绖絳绛菸烟萇苌詠咏詁诂詔诏詛诅詆诋訶诃詖诐貯贮貳贰貽贻賁贲貶贬貿贸軻轲軸轴軼轶鈔钞鈉钠鈞钧鈍钝鈐钤鈑钣閔闵閏闰閎闳隄堤飩饨飭饬馭驭傭佣傯偬僇戮勢势嗇啬嗚呜塚冢塢坞塒埘塋茔媼媪弒弑徬彷慄栗慍愠愾忾愴怆愷恺搾榨搖摇搗捣暘旸楨桢楓枫煬炀煥焕盞盏睞睐睪睾稟禀筧笕粵粤絹绢絛绦葦苇萵莴虜虏蛻蜕蜆蚬裊袅詫诧詳详詰诘詼诙詣诣誅诛詭诡詮诠詬诟賊贼賄贿貲赀賃赁賂赂賅赅軾轼輊轾違违鈷钴鉗钳鈸钹鈽钸鈾铀鉛铅鉋铇鉑铂鉉铉鉍铋鈹铍鈿钿鉚铆閘闸隕陨雋隽頑顽頊顼頒颁頌颂飼饲飴饴飾饰馳驰馱驮馴驯鳩鸠僥侥僕仆僑侨僱雇匱匮嘖啧嗶哔塹堑奪夺奩奁嫗妪寢寝屢屡嶄崭嶇岖幗帼慟恸慚惭摟搂摑掴摻掺暢畅槓杠槍枪氳氲滯滞漲涨滬沪滲渗滌涤滷卤熒荧犖荦禎祯窪洼箋笺箝钳綻绽綰绾綾绫綴缀綺绮綢绸綸纶緇缁綬绶蓆席蒞莅蓀荪蒼苍蝕蚀誣诬誡诫誥诰誨诲誘诱誑诳誚诮賑赈賒赊輒辄輓挽遜逊遙遥鉸铰銖铢鉻铬銓铨銨铵銑铣閡阂閩闽閣阁閥阀頗颇颯飒餌饵餉饷駁驳骯肮鳶鸢儂侬儈侩儉俭凜凛劊刽嘩哗噓嘘嘯啸嘰叽墳坟嫻娴嬋婵嫵妩嬌娇嬈娆嶔嵚幟帜廝厮慫怂憐怜憫悯憚惮憤愤憮怃摯挚撲扑撚捻撢掸撳揿槨椁樁桩樞枢槳桨樅枞殤殇毆殴澗涧潯浔瑩莹皚皑皺皱窯窑締缔緯纬緘缄緝缉緞缎綞缍緙缂緲缈緹缇蔭荫蔔卜蝨虱誼谊諒谅諄谆諉诿諂谄諍诤誶谇誹诽諛谀豎竖賞赏賦赋賢贤賜赐賡赓踐践踡蜷輟辍輦辇輜辎輞辋輥辊銻锑銬铐鋤锄鋁铝銳锐銼锉鋇钡閭闾頡颉頜颌餒馁駟驷駛驶駑驽駒驹駙驸魷鱿鴆鸩鴉鸦麩麸儔俦儐傧儕侪冪幂勳勋噸吨噥哝噯嗳墾垦壇坛嬝袅憲宪懍懔撻挞擄掳曄晔曇昙樸朴橢椭橈桡濃浓濁浊澦滪澠渑熾炽燐磷燄焰璣玑瞞瞒磚砖磧碛禦御窺窥築筑篤笃篩筛縑缣縈萦縛缚縞缟縝缜縉缙縐绉艙舱褲裤覦觎諦谛諺谚諫谏諱讳諜谍諧谐諮咨謁谒諭谕諳谙諶谌諼谖踴踊輻辐輳辏鄴邺錠锭錳锰錚铮錐锥錡锜錕锟錮锢錙锱霑沾靦腼頰颊頷颔頹颓頤颐餞饯餛馄餡馅餚肴駭骇駢骈鮑鲍鴕鸵鴣鸪鴦鸯鴒鸰鴛鸳嚀咛壎埙嬰婴嬪嫔嬤嬷屨屦嶼屿嶸嵘懇恳斂敛斃毙曖暧檜桧櫛栉檣樯殮殓氈毡濘泞濫滥澀涩濬浚燭烛燴烩獰狞璦瑷癆痨矯矫禪禅簍篓糞粪糝糁繆缪縷缕縲缧繃绷繅缫縴纤縹缥縵缦聳耸膾脍艱艰薔蔷薊蓟螻蝼蟈蝈褻亵褸褛覬觊謎谜謗谤謊谎謄誊謐谧賻赙趨趋轄辖輾辗轂毂轅辕輿舆醞酝鍍镀鎂镁錨锚鍥锲錘锤鍬锹鍰锾鍚钖鍔锷闊阔闋阕闈闱隸隶颶飓騁骋駿骏鮫鲛鮪鲔鮭鲑鴿鸽叢丛嚕噜壙圹壘垒懣懑擲掷攆撵擻擞擷撷檻槛檮梼歟欤殯殡瀆渎濺溅燼烬燾焘獷犷獵猎甕瓮癘疠癒愈瞼睑礎础穡穑穢秽穠秾竄窜竅窍簫箫簞箪簣篑繕缮繚缭繒缯罈坛翹翘臍脐臏膑薺荠蟯蛲蟬蝉覲觐觴觞謨谟謬谬謫谪蹣蹒蹕跸轍辙邇迩鎔熔鎊镑鎢钨鎳镍鎬镐鎰镒鎘镉鎚锤鎗枪闔阖闐阗闕阙雛雏顎颚顓颛颺扬餾馏餿馊魎魉鯊鲨鯉鲤鯽鲫鯀鲧鵑鹃鵠鹄壟垄壢坜懲惩攏拢曠旷櫥橱櫝椟櫚榈櫓橹瀟潇瀨濑瀝沥瀕濒爍烁牘牍犢犊獸兽獺獭璽玺疇畴癟瘪簾帘簷檐繭茧繹绎羶膻藪薮蠅蝇蠍蝎襠裆襖袄譁哗譎谲譏讥譙谯贈赠贊赞蹺跷轔辚轎轿醱酦鏑镝鏃镞鏜镗鏝镘鏢镖鏍镙鏘锵鏤镂鏗铿鏨錾韜韬顛颠颼飕饅馒饉馑騖骛鯧鲳鯖鲭鯛鲷鶉鹑鵲鹊鵪鹌嚶嘤懺忏攙搀朧胧櫬榇瀰弥瀲潋癢痒礪砺礬矾礫砾辮辫繽缤罌罂臚胪艦舰藹蔼藺蔺蘊蕴蠔蚝襤褴譟噪譫谵贏赢躉趸躂跶鐃铙鏽锈闡阐饑饥騫骞鰓鳃鰍鳅齟龃儷俪囁嗫囀啭囂嚣懾慑斕斓櫺棂殲歼犧牺瓔璎癩癞矓眬籐藤蘚藓蠣蛎蠟蜡襪袜譴谴譽誉贓赃躊踌躋跻轟轰辯辩鐮镰鐳镭鐺铛鐸铎鐲镯鐫镌闢辟顥颢饗飨驅驱驃骠驀蓦騾骡髏髅鰭鳍鰥鳏鶯莺鷂鹞齜龇齧啮儼俨儻傥囈呓孿孪巔巅巒峦玀猡籠笼籟籁襲袭襯衬贖赎贗赝躑踯躓踬轡辔酈郦鑄铸鑑鉴鑒鉴霽霁韃鞑韁缰驕骄驍骁鱉鳖鰱鲢鰾鳔鰻鳗鷓鹧鷗鸥鼴鼹齬龉齪龊攪搅瓚瓒竊窃纓缨纖纤臢臜蠱蛊邐逦邏逻鑣镳鑠铄靨靥饜餍驛驿鱔鳝鱗鳞鱖鳜鷥鸶攬揽羈羁蠶蚕讒谗讖谶釀酿靂雳靄霭顰颦鬢鬓魘魇鱟鲎鷺鹭鹼碱鼇鳌齷龌籬篱籮箩蠻蛮躡蹑釁衅鑲镶鑰钥顱颅黌黉矚瞩讚赞鑷镊韉鞯驢驴驥骥纜缆讜谠躪躏釅酽鑽钻鑾銮鑼锣鱷鳄鱸鲈黷黩鑿凿驪骊鸛鹳鸞鸾籲吁皁皂阨厄枒丫剮剐烴烃牋笺搨拓鄖郧漚沤銥铱撣掸澇涝遯遁踰逾鍺锗閹阉擯摈擣捣歛敛蟄蛰謅诌鍘铡餬糊嚙啮謾谩鐐镣巋岿衊蔑轝舆灕漓囓啮讕谰躥蹿顴颧麤粗銹锈叄叁壜坛礮炮竪竖綳绷罎坛翺翱藴蕴贜赃醖酝鉢钵鋭锐韮韭頽颓鼈鳖牠它痲麻痺痹矇蒙濛蒙鞦秋韆千煖暖衹只暸了硃朱踫碰瞋嗔啣衔彫雕擡抬捱挨栢柏邨村糭粽衞卫麪面峯峰滙汇搵揾靚靓嘸呒囍喜螄蛳蕁荨衕同蟎螨皸皲痾疴聵聩脛胫蟶蛏鱈鳕饃馍齶腭瑋玮煒炜燁烨瀅滢鄔邬鄺邝閆闫韞韫婭娅嫿婳慪怄鈦钛鎧铠飆飙蕎荞嫋袅摶抟';
const simple = new Map(pairs.match(/../gu)!.map(([from, to]) => [from, to]));
// Some are another character in certain words only: 計畫, 聊天紀錄, 身分證, 反覆, 甚麼, 沈睡, 帳篷, 雜誌. Anywhere else they can be
// somebody's name: 小沈睡着了, 取消沈悦的生日, 誌明 and 陳昇 are not 志明 and 陈升. In others the pair would be wrong, and the
// character stays: 乾隆, 著名, 慰藉.
const inWords = new Map('畫划紀记分份覆复甚什沈沉帳帐誌志昇升陞升甦苏'.match(/../gu)!.map(([from, to]) => [from, to]));
const another = [
  '(?<=[計计規规企籌筹])畫|紀(?=[錄録录](?!片))|(?<=身)分(?=[證証证])|甚(?=[麼麽么])|(?<=蚊)帳|帳(?=[篷幕])',
  '(?<=[答回反重覆])覆(?![蓋盖])|覆(?=[診诊查核述習习])',
  '(?<![小老阿姓叫])沈(?=[睡痛])|(?<=(?<![取打抵撤])消)沈(?![陽阳])',
  '(?<=[雜杂日標标網网墓])誌|[昇陞](?=[職职級级學学遷迁官])|(?<=[晉晋提])[昇陞]|甦(?=醒)'
].join('|');
const same = '乾(?=[隆坤])|(?<=[名原巨專专顯显])著|著(?=名[的演歌作學学企景品]|作(?![業业文]))|(?<=[慰狼])藉';
const traditional = new RegExp(`(${same})|(${another})|[${[...simple.keys()].join('')}]`, 'gu');
export const simplified = (text: string) =>
  text.replace(traditional, (char: string, as?: string, word?: string) => as ?? (word ? inWords : simple).get(char)!);
// 您 is 你, and 恁 and 俺 are how many people write 你 and 我. One character stays one character, and “恁大的雨” means so big.
export const asYouAndMe = (text: string) => text.replace(/您|恁(?![地般么大多高长冷热])/g, '你').replace(/俺/g, '我');
// Something on record may be written the other way in a message: 苏州 and 蘇州. As it was typed it counts in any case.
export const mentions = (text: string, words: string) =>
  text.includes(words) || simplified(text).includes(simplified(words));
// One name in both writings: 刘洋 and 劉洋. 鍾文 and 鐘文 are both written in traditional characters, so they are two.
export const sameName = (one: string, other: string) =>
  one === other || simplified(one) === other || one === simplified(other);
// Takes `pattern` out of a text as it reads in simplified characters, and leaves the rest the way it was written.
export function replaceRead(text: string, pattern: RegExp, as: (found: string) => string) {
  let kept = '';
  let from = 0;
  for (const { 0: found, index } of simplified(text).matchAll(pattern)) {
    kept += text.slice(from, index) + as(text.slice(index, index + found.length));
    from = index + found.length;
  }
  return kept + text.slice(from);
}
// What a rule found in the simplified reading of a message, the way the message has it. What it put together from several
// places is taken piece by piece, each as long and as soon after the one before as it comes: in “我叫李乾，昨天干活” the name
// is not written like the work.
export function asWritten(text: string, found: string): string {
  const read = simplified(text);
  const whole = read.lastIndexOf(found);
  if (whole >= 0) return text.slice(whole, whole + found.length);
  let written = '';
  let from = 0;
  for (let at = 0; at < found.length;) {
    // The longest piece is looked for by halves: where a piece stands, so does the beginning of it.
    let [size, place, over] = [0, -1, found.length - at + 1];
    while (over - size > 1) {
      const half = (size + over) >> 1;
      const next = read.indexOf(found.slice(at, at + half), from);
      if (next < 0) over = half;
      else [size, place] = [half, next];
    }
    if (size) from = place + size;
    else place = read.lastIndexOf(found[at]!);
    written += place < 0 ? found[at] : text.slice(place, place + (size || 1));
    at += size || 1;
  }
  return written;
}
