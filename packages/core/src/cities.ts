import { simplified, withoutEnd } from './language.js';

// Cities by name. A home is saved without asking and ends the one on record, so only what stands here counts as one:
// “北京比较冷” is Beijing and a remark, and “出租屋” is no city. A town or a district that is missing is not saved.
// The list is part of the website's bundle as well (it uses the crisis rules of this package), so it stays short.

// Cities of prefecture level and above, autonomous prefectures by their short name, Hong Kong, Macau and Taiwan. Some
// names mean something else first, a province (吉林) or a district of Beijing (朝阳), and count only with 市.
const large =
  '北京 上海 天津 重庆 香港 澳门 石家庄 唐山 秦皇岛 邯郸 邢台 保定 张家口 承德 沧州 廊坊 衡水 太原 大同 阳泉 长治 晋城 朔州 晋中 运城 忻州 临汾 ' +
  '吕梁 呼和浩特 包头 乌海 赤峰 通辽 鄂尔多斯 呼伦贝尔 巴彦淖尔 乌兰察布 锡林郭勒 阿拉善 沈阳 大连 鞍山 抚顺 本溪 丹东 锦州 营口 阜新 辽阳 盘锦 铁岭 ' +
  '朝阳市 葫芦岛 长春 吉林市 四平 辽源 通化 白山 松原 白城 延边 哈尔滨 齐齐哈尔 鸡西 鹤岗 双鸭山 大庆 伊春 佳木斯 七台河 牡丹江 黑河 绥化 大兴安岭 ' +
  '南京 无锡 徐州 常州 苏州 南通 连云港 淮安 盐城 扬州 镇江 泰州 宿迁 杭州 宁波 温州 嘉兴 湖州 绍兴 金华 衢州 舟山 台州 丽水 合肥 芜湖 蚌埠 淮南 ' +
  '马鞍山 淮北 铜陵 安庆 黄山 滁州 阜阳 宿州 六安 亳州 池州 宣城 福州 厦门 莆田 三明 泉州 漳州 南平 龙岩 宁德 南昌 景德镇 萍乡 九江 新余 鹰潭 赣州 ' +
  '吉安 宜春 抚州 上饶 济南 青岛 淄博 枣庄 东营 烟台 潍坊 济宁 泰安 威海 日照 临沂 德州 聊城 滨州 菏泽 郑州 开封 洛阳 平顶山 安阳 鹤壁 新乡 焦作 濮阳 ' +
  '许昌 漯河 三门峡 南阳 商丘 信阳 周口 驻马店 武汉 黄石 十堰 宜昌 襄阳 鄂州 荆门 孝感 荆州 黄冈 咸宁 随州 恩施 长沙 株洲 湘潭 衡阳 邵阳 岳阳 常德 ' +
  '张家界 益阳 郴州 永州 怀化 娄底 湘西 广州 韶关 深圳 珠海 汕头 佛山 江门 湛江 茂名 肇庆 惠州 梅州 汕尾 河源 阳江 清远 东莞 中山 潮州 揭阳 云浮 南宁 ' +
  '柳州 桂林 梧州 北海 防城港 钦州 贵港 玉林 百色 贺州 河池 来宾 崇左 海口 三亚 三沙 儋州 成都 自贡 攀枝花 泸州 德阳 绵阳 广元 遂宁 内江 乐山 南充 ' +
  '眉山 宜宾 广安 达州 雅安 巴中 资阳 阿坝 甘孜 凉山 贵阳 六盘水 遵义 安顺 毕节 铜仁 黔西南 黔东南 黔南 昆明 曲靖 玉溪 保山 昭通 丽江 普洱 临沧 楚雄 ' +
  '红河 文山 西双版纳 大理 德宏 怒江 迪庆 拉萨 日喀则 昌都 林芝 山南 那曲 西安 铜川 宝鸡 咸阳 渭南 延安 汉中 榆林 安康 商洛 兰州 嘉峪关 金昌 白银 天水 ' +
  '武威 张掖 平凉 酒泉 庆阳 定西 陇南 临夏 甘南 西宁 海东 果洛 玉树 银川 石嘴山 吴忠 固原 中卫 乌鲁木齐 克拉玛依 吐鲁番 哈密 昌吉 伊犁 喀什 和田 ' +
  '阿克苏 塔城 阿勒泰 台北 新北 桃园 台中 台南 高雄 基隆 新竹 嘉义 苗栗 彰化 南投 屏东 宜兰 花莲 台东 澎湖 金门';
// Cities of county level. One of them behind a large city is part of it: “苏州昆山”. 燕郊 is a town on paper, with more people
// than many of them.
const small =
  '燕郊 晋州 新乐 辛集 遵化 迁安 滦州 武安 南宫 沙河 涿州 定州 安国 高碑店 平泉 泊头 任丘 黄骅 河间 霸州 三河 深州 古交 高平 介休 永济 河津 原平 侯马 霍州 ' +
  '孝义 汾阳 怀仁 霍林郭勒 满洲里 牙克石 扎兰屯 额尔古纳 根河 丰镇 乌兰浩特 阿尔山 二连浩特 锡林浩特 新民 瓦房店 庄河 海城 东港 凤城 凌海 北镇 盖州 大石桥 ' +
  '灯塔市 调兵山 开原 北票 凌源 兴城 榆树市 德惠 公主岭 蛟河 桦甸 舒兰 磐石 双辽 梅河口 集安 临江市 扶余 洮南 大安 延吉 图们 敦化 珲春 龙井 和龙 尚志 五常 讷河 ' +
  '虎林 密山 铁力 同江 富锦 抚远 绥芬河 海林 宁安 穆棱 东宁 北安 五大连池 嫩江 安达 肇东 海伦 漠河 江阴 宜兴 新沂 邳州 溧阳 常熟 张家港 昆山 太仓 如皋 启东 ' +
  '海安 东台 仪征 高邮 丹阳 扬中 句容 兴化 靖江 泰兴 建德 余姚 慈溪 瑞安 乐清 龙港 海宁 平湖 桐乡 诸暨 嵊州 兰溪 义乌 东阳 永康 江山 玉环 温岭 临海 龙泉 ' +
  '巢湖 无为 桐城 天长 明光 界首 潜山 宁国 广德 福清 永安 石狮 晋江 南安 邵武 武夷山 建瓯 漳平 福安 福鼎 乐平 共青城 瑞昌 庐山 贵溪 瑞金 龙南 井冈山 丰城 ' +
  '樟树市 高安 德兴 胶州 平度 莱西 滕州 龙口 莱阳 莱州 招远 栖霞 海阳 青州 诸城 寿光 安丘 高密 昌邑 曲阜 邹城 新泰 肥城 荣成 乳山 乐陵 禹城 临清 邹平 巩义 ' +
  '荥阳 新密 新郑 登封 舞钢 汝州 林州 卫辉 辉县 长垣 沁阳 孟州 禹州 长葛 义马 灵宝 邓州 永城 项城 济源 大冶 丹江口 宜都 当阳 枝江 老河口 枣阳 宜城 钟祥 京山 ' +
  '应城 安陆 汉川 石首 洪湖 松滋 监利 麻城 武穴 赤壁 广水 利川 仙桃 潜江 天门 浏阳 宁乡 醴陵 湘乡 韶山 耒阳 常宁 武冈 邵东 汨罗 临湘 津市 沅江 资兴 洪江 冷水江 ' +
  '涟源 吉首 祁阳 乐昌 南雄 台山 开平 鹤山 恩平 廉江 雷州 吴川 高州 化州 信宜 四会 兴宁 陆丰 阳春 英德 连州 普宁 罗定 荔浦 岑溪 东兴 桂平 北流 靖西 平果 合山 凭祥 ' +
  '横州 五指山 文昌 琼海 万宁 东方市 都江堰 彭州 邛崃 崇州 简阳 广汉 什邡 绵竹 江油 射洪 隆昌 峨眉山 阆中 华蓥 万源 马尔康 康定 西昌 会理 清镇 赤水 仁怀 黔西 盘州 ' +
  '兴义 兴仁 凯里 都匀 福泉 安宁 宣威 腾冲 水富 禄丰 个旧 开远 蒙自 弥勒 景洪 瑞丽 芒市 泸水 香格里拉 澄江 米林 彬州 华阴 韩城 兴平 神木 子长 旬阳 玉门 敦煌 华亭 ' +
  '合作市 德令哈 格尔木 茫崖 同仁 灵武 青铜峡 阜康 博乐 阿拉山口 库尔勒 库车 阿图什 伊宁 奎屯 霍尔果斯 乌苏 沙湾 石河子 阿拉尔 图木舒克 五家渠 北屯 铁门关 双河市 ' +
  '可克达拉 昆玉 胡杨河 新星市 白杨市 竹北 员林 斗六';
// Larger cities abroad, by the name that is kept and what else they are called. The first English name is how it is
// said in an English reply. “Washington” alone is a state as well, and “Reading” and “Mobile” are other words.
const abroad =
  '东京/Tokyo 大阪/Osaka 京都/Kyoto 名古屋/Nagoya 横滨/Yokohama 神户/Kobe 札幌/Sapporo 福冈/Fukuoka 仙台/Sendai 广岛/Hiroshima 奈良/Nara 千叶/Chiba 川崎/Kawasaki ' +
  '埼玉/Saitama 北九州/Kitakyushu 熊本/Kumamoto 冈山/Okayama 金泽/Kanazawa 新潟/Niigata 静冈/Shizuoka 滨松/Hamamatsu 鹿儿岛/Kagoshima 长崎/Nagasaki 函馆/Hakodate 那霸/Naha 四日市/Yokkaichi ' +
  '首尔/汉城/Seoul 釜山/Busan 仁川/Incheon 大邱/Daegu 大田/Daejeon 光州/Gwangju 水原/Suwon 平壤/Pyongyang 乌兰巴托/Ulaanbaatar 新加坡/Singapore 吉隆坡/Kuala_Lumpur/KL ' +
  '槟城/Penang 新山/Johor_Bahru 曼谷/Bangkok 清迈/Chiang_Mai 普吉/Phuket 芭提雅/Pattaya 河内/Hanoi 胡志明市/胡志明/西贡/Ho_Chi_Minh_City/Saigon 岘港/Da_Nang 金边/Phnom_Penh 西哈努克/Sihanoukville ' +
  '万象/Vientiane 仰光/Yangon 曼德勒/Mandalay 马尼拉/Manila 宿务/Cebu 雅加达/Jakarta 泗水/Surabaya 万隆/Bandung 登巴萨/Denpasar 新德里/New_Delhi 德里/Delhi 孟买/Mumbai 班加罗尔/Bangalore/Bengaluru ' +
  '加尔各答/Kolkata 金奈/Chennai 海得拉巴/Hyderabad 浦那/Pune 加德满都/Kathmandu 达卡/Dhaka 科伦坡/Colombo 卡拉奇/Karachi 拉合尔/Lahore 伊斯兰堡/Islamabad 喀布尔/Kabul 塔什干/Tashkent ' +
  '阿拉木图/Almaty 阿斯塔纳/Astana 迪拜/杜拜/Dubai 阿布扎比/Abu_Dhabi 多哈/Doha 利雅得/Riyadh 吉达/Jeddah 科威特城/Kuwait_City 德黑兰/Tehran 巴格达/Baghdad 特拉维夫/Tel_Aviv 耶路撒冷/Jerusalem ' +
  '贝鲁特/Beirut 安曼/Amman 伊斯坦布尔/Istanbul 安卡拉/Ankara 第比利斯/Tbilisi 莫斯科/Moscow 圣彼得堡/Saint_Petersburg 海参崴/符拉迪沃斯托克/Vladivostok 新西伯利亚/Novosibirsk 叶卡捷琳堡/Yekaterinburg 伊尔库茨克/Irkutsk 基辅/Kyiv/Kiev ' +
  '明斯克/Minsk 华沙/Warsaw 克拉科夫/Krakow 布拉格/Prague 布尔诺/Brno 布达佩斯/Budapest 维也纳/Vienna 萨尔茨堡/Salzburg 布加勒斯特/Bucharest 索非亚/Sofia 贝尔格莱德/Belgrade 萨格勒布/Zagreb ' +
  '雅典/Athens 罗马/Rome 米兰/Milan 威尼斯/Venice 佛罗伦萨/Florence 都灵/Turin 那不勒斯/Naples 博洛尼亚/Bologna 巴黎/Paris 里昂/Lyon 马赛/Marseille 尼斯/Nice 图卢兹/Toulouse 波尔多/Bordeaux ' +
  '里尔/Lille 斯特拉斯堡/Strasbourg 南特/Nantes 伦敦/London 曼彻斯特/Manchester 伯明翰/Birmingham 利物浦/Liverpool 利兹/Leeds 谢菲尔德/Sheffield 布里斯托/Bristol 诺丁汉/Nottingham 纽卡斯尔/Newcastle ' +
  '牛津/Oxford 剑桥/Cambridge 爱丁堡/Edinburgh 格拉斯哥/Glasgow 卡迪夫/Cardiff 贝尔法斯特/Belfast 都柏林/Dublin 柏林/Berlin 慕尼黑/Munich 汉堡/Hamburg 法兰克福/Frankfurt 科隆/Cologne ' +
  '斯图加特/Stuttgart 杜塞尔多夫/Dusseldorf/Düsseldorf 多特蒙德/Dortmund 莱比锡/Leipzig 德累斯顿/Dresden 汉诺威/Hanover 不来梅/Bremen 纽伦堡/Nuremberg 波恩/Bonn 海德堡/Heidelberg 阿姆斯特丹/Amsterdam ' +
  '鹿特丹/Rotterdam 海牙/The_Hague 乌得勒支/Utrecht 埃因霍温/Eindhoven 布鲁塞尔/Brussels 安特卫普/Antwerp 布鲁日/Bruges 卢森堡/Luxembourg 苏黎世/Zurich/Zürich 日内瓦/Geneva 巴塞尔/Basel 伯尔尼/Bern 洛桑/Lausanne ' +
  '马德里/Madrid 巴塞罗那/Barcelona 瓦伦西亚/Valencia 塞维利亚/Seville 里斯本/Lisbon 波尔图/Porto 哥本哈根/Copenhagen 斯德哥尔摩/Stockholm 哥德堡/Gothenburg 马尔默/Malmo/Malmö 奥斯陆/Oslo 卑尔根/Bergen ' +
  '赫尔辛基/Helsinki 雷克雅未克/Reykjavik 塔林/Tallinn 里加/Riga 维尔纽斯/Vilnius 开罗/Cairo 亚历山大/Alexandria 卡萨布兰卡/Casablanca 突尼斯/Tunis 内罗毕/Nairobi 亚的斯亚贝巴/Addis_Ababa 拉各斯/Lagos ' +
  '阿布贾/Abuja 阿克拉/Accra 达累斯萨拉姆/Dar_es_Salaam 约翰内斯堡/约堡/Johannesburg 开普敦/Cape_Town 德班/Durban 纽约/New_York/New_York_City/NYC/Brooklyn/Manhattan/Queens 洛杉矶/Los_Angeles/LA 芝加哥/Chicago 休斯顿/休斯敦/Houston ' +
  '旧金山/三藩市/San_Francisco/SF 西雅图/Seattle 波士顿/Boston 费城/Philadelphia 华盛顿/Washington_DC 圣何塞/San_Jose 圣地亚哥/San_Diego 达拉斯/Dallas 奥斯汀/Austin 圣安东尼奥/San_Antonio ' +
  '菲尼克斯/Phoenix 拉斯维加斯/Las_Vegas 丹佛/Denver 亚特兰大/Atlanta 迈阿密/Miami 奥兰多/Orlando 坦帕/Tampa 底特律/Detroit 明尼阿波利斯/Minneapolis 匹兹堡/Pittsburgh 克利夫兰/Cleveland 哥伦布/Columbus ' +
  '巴尔的摩/Baltimore 夏洛特/Charlotte 纳什维尔/Nashville 新奥尔良/New_Orleans 盐湖城/Salt_Lake_City 波特兰/Portland 萨克拉门托/Sacramento 尔湾/Irvine 帕洛阿托/Palo_Alto 奥克兰/Auckland/Oakland 火奴鲁鲁/檀香山/Honolulu ' +
  '安克雷奇/Anchorage 多伦多/Toronto 温哥华/Vancouver 蒙特利尔/Montreal/Montréal 渥太华/Ottawa 卡尔加里/卡加利/Calgary 埃德蒙顿/爱民顿/Edmonton 温尼伯/Winnipeg 魁北克城/Quebec_City 维多利亚/Victoria 滑铁卢/Waterloo 哈利法克斯/Halifax ' +
  '墨西哥城/Mexico_City 瓜达拉哈拉/Guadalajara 哈瓦那/Havana 巴拿马城/Panama_City 波哥大/Bogota/Bogotá 利马/Lima 基多/Quito 加拉加斯/Caracas 圣保罗/Sao_Paulo/São_Paulo 里约热内卢/里约/Rio_de_Janeiro/Rio 巴西利亚/Brasilia ' +
  '布宜诺斯艾利斯/Buenos_Aires 蒙得维的亚/Montevideo 悉尼/雪梨/Sydney 墨尔本/Melbourne 布里斯班/Brisbane 珀斯/Perth 阿德莱德/Adelaide 堪培拉/Canberra 霍巴特/Hobart 惠灵顿/Wellington 基督城/Christchurch';
// Chinese cities that people write about in English. 苏州 and 福州 are meant far more often than 宿州 and 抚州.
const athome =
  '北京/Beijing 上海/Shanghai 广州/Guangzhou 深圳/Shenzhen 杭州/Hangzhou 南京/Nanjing 苏州/Suzhou 成都/Chengdu 重庆/Chongqing 武汉/Wuhan 西安/Xi’an/Xian 天津/Tianjin 长沙/Changsha 郑州/Zhengzhou 青岛/Qingdao ' +
  '大连/Dalian 厦门/Xiamen 宁波/Ningbo 昆明/Kunming 哈尔滨/Harbin 沈阳/Shenyang 济南/Jinan 合肥/Hefei 福州/Fuzhou 南昌/Nanchang 贵阳/Guiyang 南宁/Nanning 太原/Taiyuan 石家庄/Shijiazhuang 长春/Changchun 兰州/Lanzhou ' +
  '乌鲁木齐/Urumqi 拉萨/Lhasa 海口/Haikou 三亚/Sanya 珠海/Zhuhai 东莞/Dongguan 佛山/Foshan 无锡/Wuxi 常州/Changzhou 温州/Wenzhou 嘉兴/Jiaxing 绍兴/Shaoxing 桂林/Guilin 大理/Dali 丽江/Lijiang 香港/Hong_Kong 澳门/Macau/Macao ' +
  '台北/Taipei 高雄/Kaohsiung 台中/Taichung 台南/Tainan';
// Parts of a large city that people name without the city. Only those that are in one city alone: 朝阳区 and 鼓楼 are in
// several. Without them “我搬到浦东了” would leave the user in 杭州.
const districts =
  '北京/海淀/西城/丰台/石景山/昌平/顺义/望京/亦庄/回龙观/天通苑/五道口/中关村/三里屯/西二旗 上海/浦东/徐汇/徐家汇/陆家嘴/张江/静安/黄浦/虹口/杨浦/闵行/松江/青浦/奉贤/崇明 ' +
  '广州/天河/越秀/番禺/海珠/荔湾/花都 深圳/福田/罗湖/宝安/龙岗 杭州/余杭/萧山/拱墅/临平 南京/江宁/秦淮/建邺/浦口 武汉/武昌/汉口/汉阳/光谷 成都/武侯/青羊/双流/成华 ' +
  '重庆/渝北/渝中/沙坪坝/九龙坡 西安/雁塔/未央 香港/九龙/新界/旺角/尖沙咀/铜锣湾/沙田/元朗/屯门/荃湾/观塘';
// Ordinary words as well. “我住在日照很好的房间” is about the light, so nothing else may follow them.
const words = new Set(
  '日照 来宾 白银 北海 大同 安康 安宁 江山 平湖 弥勒 天门 仙桃 铁力 富锦 中山 桃园 新民 大安 高平 兴平 永安 福安 宁安 东港 新山 光州 新北'.split(
    ' '
  )
);

const parts = new Set(small.split(' '));
const known = new Map([...large.split(' '), ...parts].map(name => [name, name]));
// Nothing may follow these either, or 九龙湖 and 浦东机场 would be one.
for (const [city, ...names] of districts.split(' ').map(entry => entry.split('/')))
  for (const name of names) {
    known.set(name, city!);
    words.add(name);
  }
const spoken = new Map<string, string>();
const inEnglish = new Map<string, string>();
// “Xi’an” is typed with either apostrophe and with none.
const plain = (name: string) => name.toLowerCase().replaceAll('’', "'");
for (const entry of `${abroad} ${athome}`.split(' ')) {
  const [city, ...names] = entry.split('/') as [string, ...string[]];
  known.set(city, city);
  for (const name of names.map(name => name.replaceAll('_', ' ')))
    if (/\p{Script=Han}/u.test(name)) known.set(name, city);
    else {
      if (!inEnglish.has(city)) inEnglish.set(city, name);
      spoken.set(plain(name), city);
    }
}
// Two cities share the name, and the one in New Zealand is the larger.
spoken.delete('oakland');
const longest = Math.max(...[...known.keys()].map(name => name.length));

const province =
  '河北|山西|内蒙古?|辽宁|吉林|黑龙江|江苏|浙江|安徽|福建|江西|山东|河南|湖北|湖南|广东|广西|海南|四川|贵州|云南|西藏|陕西|甘肃|青海|宁夏|新疆|台湾';
const country =
  '中国|美国|英国|法国|德国|日本|韩国|朝鲜|蒙古|加拿大|澳大利亚|澳洲|新西兰|泰国|越南|老挝|柬埔寨|缅甸|马来西亚|印度尼西亚|印尼|印度|菲律宾|尼泊尔|意大利|西班牙|葡萄牙|荷兰|比利时|瑞士|瑞典|挪威|丹麦|芬兰|冰岛|' +
  '爱尔兰|奥地利|希腊|波兰|捷克|匈牙利|俄罗斯|乌克兰|土耳其|阿联酋|沙特|以色列|埃及|南非|肯尼亚|尼日利亚|巴西|阿根廷|智利|秘鲁|墨西哥|欧洲|非洲|北美|南美|东南亚|北海道';
const region = new RegExp(`^(?:(?:${province})(?:省|[\\p{Script=Han}]{0,3}自治区)?|${country})`, 'u');
// Away from wherever the user lived, without a name that could be kept.
const away = new RegExp(
  `^(?:(?:${province})省?|${country}|国外|海外|外[国地省市县]|老家|家乡|乡下|农村|(?:别的|其他|另[外一]个?|新)城市|[\\p{Script=Han}]{2,5}[县镇乡旗])$`,
  'u'
);

function leading(text: string, end = '') {
  for (let size = Math.min(longest, text.length); size > 1; size--) {
    const name = text.slice(0, size);
    const city = known.get(name + end);
    if (city) return { name, city, rest: text.slice(size) };
  }
}
// What follows the city is a remark about it, unless it is one of these. In doubt nothing is saved.
const notItself = new RegExp(
  [
    // Something else that is called after a city, and what is only near it: 南京路, 苏州河, 北京大学, 上海附近.
    '^(?:[东西南北中]?[一二三四五六七八九十]?[路街道巷弄]|[河湖湾桥港口门里村石陵省寺塔州区驿]|园(?!区)|公园|花园|大[厦街道学]|[东西南北]?站|机场|会[馆所])',
    '^(?:附近|旁|边|周[边围]|隔壁|对面|以|之|和(?!平|田)|跟|与|或|及|还是|到|至|两[边头地]|、|人(?![太多少很挺真好]))',
    '[店馆厦苑邸墅轩厂寨院]|(?<![读上念考])大学$|[中小]学$|小区|[花家嘉佳公田庄]园|广场|公馆|宿舍|公寓|水城|新[城村]|春天|国际|华庭|雅居|银行|公司|[拉小]面|火锅|烤鸭|楼[上下]|[我你他她它您]|[爸妈姐哥弟妹]|朋友|同[事学]|室友|亲戚|对象|孩子|儿子|女儿|老[公婆]',
    // “我住在上海的时候”, and a time that is over or has not come.
    '^的.|以前|之前|以后|之后|^[前后]|后来|然后|那(?:[会阵时段几]|么久|[一两二三四五六七八九十半]?年)|时候?$|期间|长大|出生|过$|当时|[再又].{0,3}[搬去回来]|回[来去]|搬[回走]|就(?:要|得|该)?[回走]|结束',
    // A visit.
    '出差|旅|玩|民宿|客栈|海景|景区|看病|养病|治病|住院|过[年冬节暑]|避暑|度假|暂|临时|陪[护床]|开会|面试|考试|比赛|[一两二三四五六七八九十几半\\d](?:天|晚|周|个?星期|个?礼拜)',
    // A wish or a question.
    '^是|^比(?!较)|其实|^(?:就|才能|会|要|得|能|可以|应该|也许|大概|肯定|一定|吧)|[吗么]$|吧$|怎么|什么|[好行是]不[好行是]|多好|才怪|假的|骗|玩笑|梦'
  ].join('|')
);
// The city that a phrase begins with, and what follows it. “吉林市” is no city behind the name of its province.
export function cityAt(phrase: string) {
  const text = simplified(phrase);
  const before = region.exec(text)?.[0] ?? '';
  const inside = text.slice(before.length);
  const found = (before && (leading(inside) ?? leading(inside, '市'))) || leading(text);
  // “浦东新区” is still a part of 上海, and “新北区” is not the city 新北.
  return found && { ...found, rest: found.rest.replace(found.name === found.city ? /^市(?!区)/ : /^新?区/, '') };
}
// The city that a phrase names: “北京”, “北京市朝阳区”, “江苏苏州” and “北京比较冷”. `undefined` when it is not clear.
// `alone`: nothing but a district may follow.
export function cityNamed(phrase: string, alone = false) {
  const found = cityAt(phrase);
  if (!found) return;
  const { city } = found;
  const rest = withoutEnd(found.rest, /[了啦呀啊哦噢喔咯哈呢嘛的而已\s~!.]/);
  if (!rest) return city;
  const next = leading(rest);
  // “苏州昆山” and “大连中山区” are one place, “北京上海” are two.
  if (next)
    return next.city === city || next.rest === '区' || (parts.has(next.city) && !next.rest.replace(/^市/, ''))
      ? city
      : undefined;
  if (alone && !/^[\p{Script=Han}]{1,4}[区县]$/u.test(rest)) return;
  // “龙泉驿” and “新民路” begin with the name of a small one.
  return words.has(found.name) || (parts.has(city) && rest.length < 3) || notItself.test(rest) ? undefined : city;
}
const awayEnglish =
  /^(?:abroad|overseas|another (?:city|country)|(?:the )?(?:us|usa|united states|states|uk|united kingdom|netherlands|philippines|countryside)|canada|mexico|brazil|england|scotland|wales|ireland|france|germany|italy|spain|portugal|switzerland|austria|sweden|norway|denmark|finland|poland|greece|turkey|japan|south korea|korea|thailand|vietnam|malaysia|indonesia|india|china|taiwan|australia|new zealand|egypt|south africa|california|texas|florida|new jersey|illinois|ohio|georgia|michigan|virginia|arizona|colorado|oregon|utah|nevada|hawaii|alaska|minnesota|wisconsin|pennsylvania|massachusetts|maryland|tennessee|(?:north|south) carolina|connecticut|new england|ontario|british columbia|quebec|alberta|queensland)(?= |$)/;
export const isAway = (phrase: string) => {
  const text = withoutEnd(simplified(phrase), /[了啦呀啊哦噢喔咯\s~!.]/);
  const abroad = awayEnglish.exec(text.toLowerCase())?.[0];
  return away.test(text) || (!!abroad && afterCity.test(text.slice(abroad.length)));
};
// “我搬到乌镇了” names a place that is on no list, so nobody lives in the old city any more. What has one of these in it is
// a kind of place instead, a part of some city, or how long the moving took: “搬到出租屋了”, “搬到朝阳区了”, “搬到手软了”.
const noPlaceName =
  /[的得屋房楼层室厅舍院间号栋幢墅寓店馆厂场所库站台卧宅床家地棚篷廊沟箱堂狱排环租旅宿那这哪边旁侧口处方郊区园苑府庭湾校部门组班车城市省国乡村路街巷群网星不一二两三四五六七八九十半夜早晚午天点今周年底最手腰腿脚累哭吐汗筋病力我你他她它您咱爸妈哥姐弟妹友发窗座晕昏假废器脑夹眼铺暑睡玩旅]|^[小大新老旧高古]|[上下里外内]$|附近|隔壁|对面|单位|公司|办公|出差|度假|现在|凌晨|角落|工位|码头|原址|集团|过道|隧道|玄关|窑洞|[桥空]洞|蒙古包|垃圾|中途|尽头|春节|怀疑|怀孕|虚脱|崩溃|散架|断气|绝望|想死|火大|生气|吵架|后悔|抓狂|无语|骨折|感冒|[云前后]端|桌面|[硬网]盘|微[信博]|抖音|知乎|豆瓣|推特|^(?:朝阳|鼓楼|江北|江南|和平|西湖|滨江|滨海|南山|北山|通州|宝山|白云|黄埔|龙华|光明|坪山|锦江|金牛|江岸|江汉|洪山|长宁|普陀|嘉定|金山|房山|密云|怀柔|平谷|延庆)$/;
const notPlace =
  /^(?:mac|linux|windows|android|iphone|ios|slack|notion|spotify|teams|marketing|sales|hr|finance|plan|\w+days?)\b/i;
// In English a capital is no proof: “I moved to Google”. `english` says that the user came from a city.
export function namesUnlisted(phrase: string, english = false) {
  const text = withoutEnd(simplified(phrase), /[了啦呀啊哦噢喔咯\s~!.]/);
  if (/^\p{Script=Han}{2,4}$/u.test(text)) return !leading(text) && !noPlaceName.test(text);
  const name = english && /^[A-Z][A-Za-z.'’-]{1,15}(?: [A-Z][A-Za-z.'’-]{1,15}){0,2}/.exec(text)?.[0];
  return !!name && afterCity.test(text.slice(name.length)) && !spoken.has(plain(name)) && !notPlace.test(name);
}

// “Boston now” and “San Francisco with two cats”. A second place, or a visit, is not where somebody lives.
const afterCity =
  /^(?:$| (?:from .*|and (?:i|we|it|it['’]s|i['’]m|the|my|our|there|this|everything) .*|now|right now|currently|these days|at the moment|again|already|alone|by myself|with .*|but .*|because .*|since .*|(?:last|this) (?:week|month|year|spring|summer|fall|autumn|winter)|yesterday|today|recently|(?:a few|a couple of|two|three|\d+) (?:days|weeks|months|years) ago|for (?:work|good|school|college|university|(?:\d+|a few|many|two|three|four|five|six|seven|eight|nine|ten) years)(?: now)?)$)/;
export function englishCityNamed(phrase: string) {
  const text = withoutEnd(plain(phrase), /[\s.!]/);
  const list = text.split(' ', 4);
  for (let size = list.length; size > 0; size--) {
    const name = list.slice(0, size).join(' ');
    const city = spoken.get(name);
    if (city) return afterCity.test(text.slice(name.length)) ? city : undefined;
  }
}
// A rendering for an English reply. The Chinese name stays the one that is kept.
export const cityInEnglish = (city: string) => inEnglish.get(city) ?? city;
