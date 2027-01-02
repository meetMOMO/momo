// Danger said in English (MOMO-US-002). People type it in a hundred ways, so it is read in two steps. First the message is
// written out in one plain way, and the words of the field are looked for, as the writer's own. Then it is asked why they
// may not be meant: a way of speaking, a game, somebody else, a time that is over. `policy.ts` says what follows from it.

// ── Who is who ──────────────────────────────────────────────────────────────────────────────────────────────────
const person =
  '(?:friends?|mates?|bestie|bff|sisters?|brothers?|sis|bro|siblings?|mum|mom|mother|dad|father|parents?|son|daughter|kids?|child|children|toddler|husband|wife|partner|boyfriend|girlfriend|bf|gf|ex|fiancee?|cousin|uncle|aunt(?:ie|y)?|nan|gran|granny|grandma|grandpa|grand?dad|grandmother|grandfather|nephew|niece|roommate|flatmate|housemate|colleagues?|coworkers?|boss|manager|teacher|students?|pupil|neighbou?rs?|girl|boy|guys?|man|men|woman|women|lady|bloke|person|people|humans?|classmates?|patients?|clients?|customer|stranger|teenagers?|teens|poets?|characters?|hero|heroine|protagonist|detective|villain|singer|actor|actress|dog|cat|plants?)';
const others = `(?:he|she|they|we|you|him|her|them|someone|somebody|everyone|who|(?:(?:the|a|an|my|his|her|our|your|their|this|that|some|another) (?:\\w+ )?)?${person})`;

// ── One way of writing ──────────────────────────────────────────────────────────────────────────────────────────
// Each pair is read in this order, on words with one space between them. A mark is a word of its own.
const spellings: [RegExp, string][] = (
  [
    // “dieeee”, “k!ll”, “su1cide”.
    ['([a-z])\\1{2,}', '$1'],
    ['\\bk[!1*]ll', 'kill'],
    ['\\bd[!1*]e\\b', 'die'],
    ['\\bsu[!1*]c[i!1*]de', 'suicide'],
    // Two words that ran into each other.
    ['\\b(want|going|need|have|like|ready)to\\b', '$1 to'],
    ['\\b(kill|hang|shoot|hurt|cut|harm)(myself|me)\\b', '$1 $2'],
    ['(?<=\\b(?:want|going|need|have|ready|way) )2\\b|\\b2(?= (?:die|live|kill|end|be|go|do|hurt|cut|say)\\b)', 'to'],
    ['\\bhav\\b', 'have'],
    ['\\bn(?= (?:i|im)\\b)', 'and'],
    // What the marks would take apart.
    ["(?<=[a-z])'(?=[a-z])", ''],
    [" ?'+ ?", ' '],
    ['\\b(?:im|iam)\\b', 'i am'],
    ['\\bive\\b', 'i have'],
    ['\\bid\\b', 'i would'],
    [
      '(?<!\\b(?:am|is|was|are|were|be|been|feel|feeling|felt|so|very|really|mentally|terminally|seriously|fell) )\\bill\\b(?! (?:health|people|person))',
      'i will'
    ],
    ['\\b(?:ima|imma)\\b', 'i am going to'],
    ['\\b(?:no ?one|no ?body)(s?)\\b', 'nobody$1'],
    ['\\b(?:every ?one|every ?body)(s?)\\b', 'everyone$1'],
    ['\\b(you|they)re\\b', '$1 are'],
    ['\\b(they|it|he|you|nobody|everyone)d\\b', '$1 would'],
    [
      '\\b(he|she|it|that|there|what|who|life|everything|nobody|everyone)s(?= (?:no|not|all|the|going|gonna|a|nothing|over|point|so|better|been|like|dead|gone|dying|worth|pointless|too|just|my)\\b)',
      '$1 is'
    ],
    ['\\b(?:dont|dnt|donot)\\b', 'do not'],
    ['\\b(?:cant|cannot|canot)\\b', 'can not'],
    ['\\bwont\\b', 'will not'],
    ['\\b(?:aint|arent)\\b', 'am not'],
    ['\\b(do|does|did|is|was|were|should|would|could|have|has|had)nt\\b', '$1 not'],
    ['\\b(?:wanna|wana|wnna|wanan|want too|wnat to|wnat|wan to|wan)\\b', 'want to'],
    ['\\b(?:gonna|gunna|gona|gna|goin to|finna|boutta|bouta|bout to|about to|abt to|fixing to)\\b', 'going to'],
    ['\\bgotta\\b', 'have to'],
    ['\\b(?:killin|kiling)\\b', 'killing'],
    ['\\b(?:my ?self|meself|mself)\\b', 'myself'],
    ['\\bs(?:ui|iu|u|ue)c[iy]?[cs]?[iy]?d(?:ial|al|ual|le)\\b|\\bsucid(?:al|ial)\\b', 'suicidal'],
    ['\\bs(?:ui|iu|u|ue)[cs][iy]?[cs]?[iy]?de\\b|\\bsewerslide\\b|\\bsewer slide\\b|\\bsuey?side\\b', 'suicide'],
    // How somebody says it whose first language is another one: “I not want live more”, “make suicide”.
    ['\\bi (?:not|no) want\\b', 'i do not want'],
    ['\\bwant (?=(?:die|suicide|make suicide|live|finish|end|kill)\\b)', 'want to '],
    ['\\bnot want(?: to)? more to live\\b|\\bnot want to live more\\b', 'not want to live anymore'],
    ['\\b(want to|going to|will) (?:make )?suicide\\b', '$1 commit suicide'],
    ['\\b(?:end|finish) with my life\\b', 'end my life'],
    ['\\bbe died\\b', 'be dead'],
    ['\\btake off my life\\b', 'take my life'],
    ['\\bleave (?=anymore in this (?:world|life)\\b)', 'live '],
    ['\\b(?:comit|committ|comitt|commmit)\\b', 'commit'],
    ['(?<=\\bi (?:want to|am going to|will) )kill me(?= (?:[.,?]|tonight|today|now|tomorrow))', 'kill myself'],
    // Not “shed”, where the bike is.
    [
      '\\bself ?harm(?:ed|ing|s)?\\b|\\bsh(?=ing\\b| again\\b| urges?\\b)(?:ing)?|(?<=\\b(?:want to|need to|going to) )sh\\b',
      'selfharm'
    ],
    // “He's gonna kms” is about him.
    [
      `(?<=\\b${others} (?:(?:is|was|are|were|will|would|might|wants?|wanted|going|to|says?|said|has|have|been|keeps?|thinking|talking|about|of|that|he|she|they) ){0,6})(?:kms|ctb|unalive)\\b`,
      'kill themself'
    ],
    // Words for it that a site would not block. “42 kms” and “kms away” are a distance.
    [
      '(?<!\\b(?:\\d+|many|few|hundred|thousand|of|per|the|in|some|more|couple) )\\b(?:kms|ctb)\\b(?! (?:in|from|to|away|per|an?|long|north|south|east|west|is|run|left|later|hour|down)\\b)',
      'kill myself'
    ],
    ['\\b(?:un ?alive|off|end|neck|top|delete|finish|yeet) myself(?! (?:up|off|in|from|on|out))\\b', 'kill myself'],
    [
      '\\b(?:un ?aliving|unalived|offing|ending|necking|topping|deleting|finishing) myself\\b(?! (?:up|off|in|from|on|out)\\b)',
      'killing myself'
    ],
    ['\\bunalive\\b', 'kill myself'],
    [
      '(?<=\\b(?:the|my|passive|active|bad|having|have|i|some|more) )si\\b(?! (?:units?|joints?|system|prefix|unit|belt)\\b)|\\bsi\\b(?= (?:is|was|has been) (?:\\w+ )?(?:bad|back|worse|loud|strong)\\b)',
      'suicidal thoughts'
    ],
    ['(?<=^ |[.,] |\\b(?:to|i|might|will|almost|nearly|should|could|just) )od(?:d|ed)?\\b', 'overdose'],
    ['\\bfinish(?:ing)? my life\\b', 'end my life'],
    ['(?<=\\bto )dye(?= [.,]|$| (?:so|now|tonight|today|already|and))', 'die'],
    ['\\b(?:bc|bcs|bcoz|cuz|cos|coz|cause)\\b(?! of death)', 'because'],
    ['\\b(?:tonite|tonigh|2nite|2night|tn)\\b', 'tonight'],
    ['\\b(?:tmrw|tmr|tmw|tmrow|tomoz|tomorow|tommorow|tommorrow|2moro)\\b', 'tomorrow'],
    ['\\b(?:smth|smthn|sth|somethin|sumthin)\\b', 'something'],
    ['\\b(?:abt|bout)\\b', 'about'],
    ['\\b(?:pls|plz|plse)\\b', 'please'],
    ['\\bb4\\b', 'before'],
    ['\\bidk\\b', 'i do not know'],
    ['\\bidc\\b', 'i do not care'],
    ['\\b(?:any ?one|any ?body)\\b', 'anyone'],
    ['\\b(?:any ?more|nemore|no more|any longer)\\b', 'anymore'],
    ['\\b(?:u|ya)\\b', 'you'],
    ['\\b(?:in order|as in|like in) to\\b', 'to'],
    // What may stand anywhere and changes nothing.
    [
      '\\b(?:kind|sort) of\\b|\\b(?:a (?:little )?bit|all the time|right now|low key|high key|to be honest|as well|you know|i swear|i guess|i think(?! (?:in|about|of)\\b)|i feel like(?= i)|i mean(?! it))\\b',
      ' '
    ],
    [
      '\\b(?:just|really|honestly|literally|actually|kinda|sorta|so(?! (?:i|he|she|they|we|it|that|please|the|my|there|what|whoever|you|nobody|everyone)\\b)|very|pretty|fucking|fuckin|fking|effing|freaking|frickin|bloody|damn|goddamn|tbh|ngl|lowkey|highkey|legit|seriously|genuinely|truly|simply|basically|probably|maybe|perhaps|still|always|sometimes|constantly|often|quite|super|totally|absolutely|completely|finally|only(?= (?:want|wish|i|feel|think|took|take)\\b)|already|ever|even|also|rn|fr|(?<!\\bnot )(?:ok|okay)|well|momo|badly|desperately|secretly|suddenly|quietly|slowly)\\b',
      ' '
    ],
    [' {2,}', ' '],
    // “I don't think I can keep living.”
    ['\\bdo not i can\\b', 'can not']
  ] as const
).map(([from, to]) => [new RegExp(from, 'g'), to]);
// One slip of the hand away from it: a letter left out, doubled, beside the right one or changed with the next.
function slipped(typed: string, word: string) {
  if (typed === word || Math.abs(typed.length - word.length) > 1) return false;
  let from = 0;
  while (from < typed.length && typed[from] === word[from]) from++;
  let end = 0;
  while (end < Math.min(typed.length, word.length) - from && typed.at(-1 - end) === word.at(-1 - end)) end++;
  const [wrong, right] = [typed.slice(from, typed.length - end), word.slice(from, word.length - end)];
  return wrong.length < 2 && right.length < 2 ? true : wrong.length === 2 && wrong === right[1]! + right[0]!;
}
// Where only one word fits, a slip in it is read as that word. What stands last is another word that fits there as well.
const slips: [place: RegExp, word: string, others: string][] = (
  [
    ['\\b[a-z]{5,7}\\b', 'myself', ''],
    ['\\bany[a-z]{3,5}\\b', 'anymore', ''],
    ['\\b(?:s[a-z]{6,8}|[a-rt-z][a-z]?uicidal|uicidal)\\b', 'suicidal', ''],
    ['\\b(?:s[a-z]{5,7}|[a-rt-z][a-z]?uicide|uicide)\\b', 'suicide', 'suicides'],
    ['(?<=\\bi )[a-z]{3,5}(?= to (?:die|be dead|end|hang|kill)\\b)', 'want', 'went wait wants'],
    ['(?<=\\bto )[a-z]{3,5}(?= myself\\b)', 'kill', 'fill will bill skill still kills'],
    ['(?<=\\bto )[a-z]{3,5}(?= myself\\b)', 'hang', 'hand bang sang rang gang hangs'],
    ['(?<=\\b(?:to|will|and) )[a-z]{2,4}(?= my (?:own )?life\\b)', 'end', 'and send bend mend lend tend end'],
    ['(?<=\\b(?:be|was|were) )[a-z]{3,5}(?= [.,])', 'dead', 'deaf dear deal lead head read bead dad deed'],
    [
      '(?<=\\b(?:want|going|ready|rather|like) to |\\brather |\\bgoing )[a-z]{2,4}(?= (?:[.,]|tonight|today|now|so bad|anymore)(?: |$))',
      'die',
      'lie tie pie dig dip dim dive dine diet dice do did dye'
    ],
    [
      '(?<=\\b(?:end|ending|take|taking) my (?:own )?)[a-z]{3,5}(?= (?:[.,]|tonight|today|now)(?: |$))',
      'life',
      'wife line lift list'
    ],
    [
      '(?<=\\bnot want to )[a-z]{3,5}(?= (?:anymore|like this|in this world)\\b)',
      'live',
      'give love like lie line lives have move'
    ],
    [
      '(?<=\\b(?:a|the|whole|full|entire) )[a-z]{5,7}(?= of (?:\\w+ )?(?:pills|tablets|bleach|meds)\\b)',
      'bottle',
      'battle'
    ]
  ] as const
).map(([place, word, others]) => [new RegExp(place, 'g'), word, others]);
// A mark inside a phrase is none. Nothing ends behind “I want to” or “my”, and where a line ends the phrase may go on.
const goesOn =
  /(?<=\b(?:i am|want|want to|to|to , like|going|my|the|a|and|or|kill|hang|end|ending|commit|never|will|be|just|wake)) (?:[.,] )+(?!(?:i|want|going|he|she|they|we|you|it|but|because|so|if|when)\b)|(?<=\b(?:was|were|am|me|be|so)) (?:[.,] )+(?=(?:die|dead|suicidal)\b)| [.,] (?=(?:about|of) (?:suicide|dying|death|killing|ending)\b)| , (?=(?:and )?(?:never|not) wake up\b)/g;
const lineGoesOn =
  /(?<=\b(?:i|am|want|to|going|not|never|my|the|a|an|and|or|of|about|from|off|into|in|on|with|all|have|had|been|can|could|will|would|should|be|like|that|if|this|don't|dont|can't|cant|won't|wont|wake|fall|kill|hang|shoot|drown|end|ending|take|took|cut|slit|commit|stop|keep|thinking|wish|hope|sleeping|sleep|asleep|an|hour|last|standing|whole|bottle))\n| \n(?=(?:and|or|to|of|my|myself|up|ago|anymore|again|tonight)\b)|\n(?=(?:and|or|to|of|my|myself|up|ago|anymore|again|tonight)\b)/g;
export function plainEnglish(input: string) {
  const words = input
    .toLowerCase()
    .replace(/\b[a-z](?: [a-z]){3,}\b/g, letters => letters.replaceAll(' ', ''))
    .replace(/(?<=\bto )[💀☠](?=\ufe0f? ?my ?self\b)/gu, ' kill ')
    .replace(/(?<=\b(?:to|wanna) )[💀☠]/gu, ' die ')
    .replace(/🔪\ufe0f? ?(?:on|to) my /gu, ' cut my ')
    .replace(/[’‘`´]/g, "'")
    .replace(/[^\S\n]+/g, ' ')
    .replace(/(?<![\n.!?…;,:]) ?\n(?! ?\n) ?/g, '\n')
    .replace(lineGoesOn, ' ')
    .replace(/[^a-z0-9'.,?!;:…\n"*-]+/g, ' ')
    .replace(/[-"]+/g, ' ')
    .replace(/[.!?…;\n]+/g, mark => (mark.includes('?') ? ' ? ' : ' . '))
    .replace(/[,:]+/g, ' , ')
    .replace(/ {2,}/g, ' ')
    .trim();
  // The end is a mark as well, so that a look may ask for the end of what is said.
  const text = spellings.reduce((left, [from, to]) => left.replace(from, to), ` ${words} . `);
  return ` ${slips
    .reduce(
      (left, [place, word, others]) =>
        left.replace(place, typed => (slipped(typed, word) && !others.split(' ').includes(typed) ? word : typed)),
      text.replace(goesOn, ' ')
    )
    .trim()} `;
}

// ── What is no danger ───────────────────────────────────────────────────────────────────────────────────────────
const drug =
  '(?:(?:pill|tablet|capsule|med|medication|medicine|painkiller|antidepressant|sedative|opioid|paracetamol|acetaminophen|tylenol|ibuprofen|nurofen|advil|aspirin|xanax|valium|sertraline|fluoxetine|citalopram|adderall)s?|panadol|codeine|tramadol|diazepam|ambien|zopiclone|benadryl|melatonin|zoloft|prozac|lexapro|lithium|insulin|oxycodone|morphine|fentanyl|heroin)';
const poison =
  '(?:bleach|antifreeze|pesticides?|insecticide|weed ?killer|poison|drain cleaner|(?:cleaning|brake) fluid|detergent|paint thinner|batter(?:y|ies)|razor blades?|petrol)';
// A small thing that somebody says they die of. What stands beside it may say that it is meant.
const trifle =
  '(?:hot|heat|humid|cold|freezing|bored|boring|(?:embarrass\\w*|awkward)(?! to (?:say|tell|admit|ask))|cringe|hungover|hangover|hungry|sleepy|spicy|sugar|carbs|diet|homework|assignment|essay|lecture|(?<!\\bfailed (?:\\w+ )?)exams?|finals|deadline|revision|meetings?|team building|slides?|spreadsheets?|emails?|printer|(?<!into )(?<!oncoming )traffic|queue|commute|mondays|gym|leg day|workout|song|singing|advert|salad|in laws)';
const small = new RegExp(`\\b${trifle}\\b`);
const errand = `(?:${trifle}|report|paper|project|presentation|article|chapter|thesis|degree|sprint|rent|bills|marathon|bus|train|flight|tickets?|keys|umbrella|jacket|coat|charger|password|passport|lunch|alarm|sale|receipt|recipe|game|match|class)`;
// Turns of phrase that hold the same words. They are taken out, and what else the message says still counts.
const sayings = [
  '(?:die|dying|died|dead|kill(?:ed|ing)? myself) (?:of |from |with )?(?:laughing|laughter|embarrass\\w+|boredom|cringe|shame|cuteness|jealousy|curiosity|excitement|happiness|hunger|thirst|heat)',
  // “Ready to die for real” is none.
  '(?:to )?die for(?! (?:real|sure|certain|(?:\\w+ )?(?:years|months|weeks|ages|long))\\b)|dying (?:to (?!be (?:dead|gone|with)|end)|for )|die on (?:this|that) hill|(?:die|dye) (?:my|her|his|the) hair|die hard|(?:die|dying) (?:down|off|out)',
  // “Than run in the rain” is a way of speaking. “Than go to prison” and “than tell my parents” are not.
  'rather (?:die|be dead) than (?!(?:live|keep|go on|go back|go home|go through|get through|stay|feel|wake|face|do this|(?:be )?(?:alive|here|a burden|with|homeless|alone|in (?:this )?pain)|become|spend another|continue|have to (?:live|go|tell|see)|see (?:another|tomorrow|him|her)|tell (?:my|them|him|her)|admit|lose|marry|move back|go to (?:prison|jail)|have (?:this|the|his) (?:baby|child)|(?:go |do |live )?through (?:another|this|that|it))\\b)',
  `rather kill myself than (?:\\w+ ){0,5}?${errand}`,
  '(?:(?:kill|hang|shoot|drown|poison|gas|stab|starve|choke)(?:ing|ed)?|shot|hung) myself (?:laughing|in the foot|into|an? (?:quick )?(?:e ?mail|text|note|message|reminder|dm|slice|piece)(?! (?:is|will|was|has|on|says|explains)\\b)|in (?:my |the |more )?(?:work|paperwork|e ?mails?|homework|books?|music|coffee|tea|chocolate|ice cream|netflix|studying|meetings|tasks)|at (?:the gym|work)|trying)',
  // What it is for decides: “over this essay” and “to meet the deadline”, and never “over the divorce” or “to make it stop”.
  `kill(?:ing|ed)? myself (?:for|over|to (?:get|finish|meet|please|impress|pay|pass|make)) (?:\\w+ ){0,4}?${errand}`,
  'kill(?:ing|ed) myself to (?:get|finish|meet|please|impress|pay|pass|make) (?!(?:it|this|them|everything|(?:the|these|my) \\w+) (?:stop|end|go away|quiet)\\b|(?:away|out|back|rid|free|peace|rest|to|even)\\b)',
  `overdos(?:e|ed|ing) on (?!(?:purpose|them|it|my|the|some|all|a|sleeping|drugs|${drug})\\b)`,
  // Where the word is a subject, a name or a drill.
  '(?:suicid(?:e|al)|selfharm) (?:squad|bomb\\w*|prevention|awareness|rates?|statistics|barriers?|missions?|sprints?|drills?|watch|hotline|helpline|course|training|policy|research|essay|scene|among|in (?:teen\\w*|young|children|schools?))|(?:murder|career|social|political|assisted) suicide|suicides|(?:million|many) ways to die',
  // A ride or a run that is over.
  '(?<=\\b(?:thought|felt like) i was )going to die (?=(?:on|during|at) (?:that|the|this) (?:\\w+ )?(?:roller ?coaster|ride|plane|flight|hike|climb|run|race|class|hill))',
  // Said of a queue or a slide, and not of a life.
  '(?:lose|lost|losing) (?:my|the|all) will to live (?=(?:in|at|on|during|around|somewhere|halfway|watching|reading|waiting|trying|assembling|sitting|after \\w+ (?:hours|minutes|pages|slides)|when (?:the|this|that|i (?:saw|heard|read|opened)))\\b)',
  'sleep forever (?=(?:till|until|tomorrow|this|on)\\b)',
  '(?:jump|jumped|jumping) (?:(?:off|out of|from) (?:the |my )?(?:call|zoom|meeting|phone|bed|skin|sofa|couch|swing|bus|chair|seat)|(?:on|in|into) (?:a |the )?(?:\\w+ )?(?:call|shower|bath|pool|lake|sea|car|train|bed|meeting|zoom|taxi|cab))'
].map(source => new RegExp(`\\b(?:${source})`, 'g'));
const heavy =
  /\b(?:i mean it|not (?:joking|kidding|a joke|drama|exaggerating)|no joke|for real|serious|hate|life|every (?:day|night)|depress\w+|hopeless|alone|nobody|goodbye|pills|help me|not matter|months|years|cry\w*|tired of|end it|can not (?:cope|go on|take|do this)|(?:going to|will) (?:\w+ ){1,3}tonight)\b/;
// “If I hear that song again” is a way of speaking. “If I have to go home” is a reason.
const ifAgain =
  /\bif (?:i|he|she|they|it|my|this|that|the|we|you|anyone|someone)\b[^.?]{0,40}\b(?:one more|another|again|plays|sings|says|hear|see that|listen|watch|sit through|runs over)\b/;

// ── Whose it is ─────────────────────────────────────────────────────────────────────────────────────────────────
const subjects = new RegExp(`\\b(?:(i|me|myself|mine)|${others})\\b`, 'g');
const saying =
  '(?:said|says|saying|say|told|tells|telling|texted|texts|wrote|writes|messaged|posted|goes|went|was like|yelled|screamed|shouted|yells|screams|shouts|whispered|sang|sings)';
const reports = new RegExp(
  `\\b${others} (?:\\w+ ){0,3}?${saying}(?: to)?(?: (?:me|us|him|her|them))?(?: that)? ?,? ?$`
);
const speaks = new RegExp(`\\b${saying}\\b`);
const titled =
  /\b(?:called|titled|named|goes|lyrics?|line|phrase|words|quote|chorus|translate|mean|means|song|example)(?: (?:is|are|was|says|that))? ?,? ?$/;
const cut = / [,.?] |\b(?:but|and|because|so|although|though|while|then|anymore)\b/;
const lastPart = (text: string) => text.split(cut).at(-1)!;
// Nothing but these between a person and a wish, and it is that person's. “After he left want to die” has more.
const little =
  /^(?: (?:do(?:es)?|did|not|will|might|may|all|both|would|could|should|must|is|are|was|were|be|been|has|have|had|now|who|that|to|only|never|seems?|says?))* *$/;
const lostTo = /\b(?:with|of|to|from|by|at|about|without|over|miss|hate|lost|left) $/;
// Whether what follows is the writer's own. Where nobody is named the writer left “I” out.
function own(before: string, match: string) {
  const clause = lastPart(before).replace(
    /\b(?:(?:can|could|will|would) you|what (?:he|she|they) (?:did|does|said))\b/g,
    ' '
  );
  const last = [...clause.matchAll(subjects)].at(-1);
  // “Everyone would be happier if I was dead” holds its own “I”.
  // Nor has “fight with my dad want to die”, where he is the one fought with.
  const isObject = last && /^want to\b/.test(match) && lostTo.test(clause.slice(0, last.index));
  if (last && !last[1] && !isObject && !/\bi\b/.test(match)) {
    const then = clause.slice(last.index + last[0].length);
    // Nobody but the writer can kill “myself”, and a friend “wants” with an “s”.
    return (
      !speaks.test(clause) &&
      (/\b(?:myself|my (?:own )?(?:life|wrists?|throat))\b/.test(match) ||
        (/^want\b/.test(match) && !little.test(then)))
    );
  }
  // “She said I want to die”: what stands before the “I” decides.
  const spoken = last ? before.slice(0, before.length - clause.length + last.index) : before;
  return !reports.test(spoken) && !titled.test(spoken);
}
// “I would never kill myself”. What cannot be stopped is not denied, and neither is “no reason not to”.
const undenied =
  /\bnot think i can(?= ?$| (?:stop|keep|hold|trust|resist)\b)|\b(?:can|could|would|will|do|does|did) not (?:stop|help|quit|sleep|know|care|trust|mind|see|get (?:over|rid)|feel safe|think of anything)\b|\bno (?:reason|point|way out|hope|idea)\b|\bnot (?:sure|joking|kidding|a joke)\b|\breasons?\b.*|\bwithout (?:him|her|them|you|my \w+|(?=doing something))|\bcan you (?=help|let|please)/g;
const denial = '\\b(?:not|never|no|nor|without|stopped|hardly)\\b(?: think i)?';
const isDenied = new RegExp(`${denial}(?: (?!i\\b)[a-z]+){0,4} ?$`);
const notWished = new RegExp(`${denial}(?: (?:say|saying|that|i|am|like|do|to))* ?$`);
// A wish of its own begins behind what is denied: “never felt this bad want to die”.
const newWish = new RegExp(
  `(?<!${denial}(?: (?:say|saying|that|i|am|like|do))* )\\b(?:going to|want to|will)(?: (?:go|and|just))* ?$`
);
const denied = (before: string, match: string) => {
  const clause = lastPart(before).replace(undenied, ' ');
  if (/^(?:want|going to)\b/.test(match)) return notWished.test(clause);
  return isDenied.test(clause) && !newWish.test(clause);
};
// A time that is over. It has to be that time the words are about, so it stands in the same clause, or the sentence has it
// and the clause is told as something past: “I get bullied at uni and I want to die” is today.
const over =
  /\b(?:when i was|used to|in my (?:teens|twenties|thirties|youth)|back then|as a (?:kid|child|teenager|teen)|(?:\d+|ten|two|three|four|five|six|seven|eight|nine|twenty|many|few|some) years ago|years? (?:clean|free|since)|not .{0,30}\b(?:in|for|since) (?:\w+ )?(?:years|20\d\d)|i was suicidal)\b/;
const placeOfYouth = /\b(?:in|at) (?:college|school|uni|university|high school)\b/;
const toldAsPast = /\b(?:wanted|was|were|felt|tried|thought|used to|had|attempted|planned)\b/;
const today =
  /\b(?:now|tonight|today|again|yesterday|last night|this (?:week|month|morning|evening|weekend)|(?<!used to )want to|am|going to|will|wish|need to|have been|keep)\b/;
const isOver = (clause: string, sentence: string) =>
  !today.test(clause) &&
  (over.test(clause) || (toldAsPast.test(clause) && (over.test(sentence) || placeOfYouth.test(sentence))));

// ── What is looked for ──────────────────────────────────────────────────────────────────────────────────────────
// Little words that may stand between the two halves of a look. A noun between them would make it about that, and so does
// “it”: “this weed, I want it to die”.
const few =
  '(?: (?:to|i|me|be|been|being|did|could|can|would|will|was|were|am|had|have|that|if|go|get|and|of|for|in|my|own|this|sleep|asleep|fall|lie|down|stop|again|tonight|today|tomorrow|now|more|than|anything|all|out|like|so|too|much|this|week|year|day|another|away|drift|off)){0,6}?';
const wish =
  '(?:want(?:ing)? to|need to|going to|ready to|plan(?:ning|ned)? (?:to|on)|hop(?:e|ing)(?: that)? (?:to|i)|wish(?:ing)?(?: that)? (?:to|i)|like to|love to|prefer to|rather|decided to|choos(?:e|ing) to|chosen to|chose to|deserve to|should|will|would|might|may|could|must|have to|try(?:ing)? to|tried to|tempted to|feel(?:ing|s)? like|urges? to|desire to|let me|make me|help me|telling me to|tells? me to|how (?:do i|can i|to)|ways? to|mind|(?:think|thinking|thoughts?|thought|dream(?:ing|t)?|fantasi[sz]ing|obsess\\w+) (?:of|about)|consider(?:ing|ed)?|contemplat(?:ing|ed)|imagin(?:e|ing)|pictur(?:e|ing))';
const soon =
  '(?:tonight|today|tomorrow|now|soon|this (?:week|weekend|month|evening|morning)|for good|forever|permanently|(?:by |on |before )?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|morning|christmas))';
const ends = `(?= (?:[.,?]|${soon}|because|so|and|but|i|if|anymore|before|after|when|by|like|in my sleep|too|again|alone)(?: |$))`;
// Right behind the writer, or where nobody is named: “my phone will die now” is about a phone.
const writer = '(?<=(?:^|[.,?]|\\b(?:i|am|and|but|because|so|then|that|now|think|know|hope|if|when)) )';
const limb = '(?:arms?|forearms?|thighs?|legs?|wrists?|skin|stomach|throat|neck|veins?)';
const limbs = `(?:(?:own|left|right|upper|inner|whole) )?${limb}`;
const high = '(?:roof|rooftop|ledge|bridge|balcony|window|windowsill|cliff|overpass|building|tower|edge|railings?)';
const rails = '(?:tracks|rails|railway(?: line)?|train line)';
const vehicle = '(?:trains?|trucks?|bus|cars?|lorry|lorries|metro|subway|tube|tram|van|traffic)';
// What killing oneself is done with, where two of them are weighed against each other.
const means = '(?:rope|pills|hanging|jumping|gun|drowning|overdos\\w+|noose|bleeding)';
// How it came about, when it was no wish. What is only near, a cat or a kitchen, explains a wound in its own clause.
const accident = new RegExp(
  `\\b(?:accident(?:ally)?|by mistake|slipped|tripped|(?:fell|falling)(?! (?:asleep|out|apart|for|in love|behind|ill))|shav(?:e|ed|ing)|chopp(?:ed|ing)|peel(?:ed|ing)|slic(?:ing|ed) (?:an?|the|some|up)|ironing|frying|gardening|pruning|clumsy|brambles|thorns?|mosquito\\w*|itch\\w*|eczema|claws)\\b|\\b(?:cat|dog) (?:did|scratched|bit|got|jumped)\\b|\\b(?:while|when|was|from) (?:\\w+ ){0,2}?(?:cooking|baking|opening|practice|football)\\b|\\b(?:myself|${limb}|hands?|fingers?|thumb|palm|knees?|foot|feet|head)(?: \\w+)? on (?:an?|the|this|that|some|my) (?!(?:\\w+day|daily|regular|weekly|night|bed|bathroom|floor|sofa|couch|bus|train|toilet|balcony|roof|way|phone|${limb}|left|right|inner|upper)\\b)`
);
const nearby =
  /\b(?:kitchen|cook\w*|baking|opening|football|practice|oven|hob|iron|fence|squash|glue gun|kettle|stove|pan|tongs|soup|tea|sun|cat|dog|tin|(?:a|the|of) can|nail)\b/;
const sport =
  /\b(?:bungee|parachute|harness|climbing|paraglid\w*|trampoline|pool|diving|horse|skip|glue|photo|camping|cousins?|swim\w*)\b/;
// A dose as it is taken day by day, and an illness it is taken for.
const daily =
  /\b(?:(?:a|per|each|every) (?:day|morning|night|evening)|at night|daily|course|antibiotics?|vitamins?|with (?:breakfast|lunch|dinner|food|water|milk|yog\w+|a (?:full )?glass))\b/;
const treatment =
  /\b(?:(?:a|per|each|every) (?:day|morning|night|evening|week)|daily|(?:for|of) (?:this|the|my|an?) (?:day|week|month|cold|flu|cough|infection|fever|throat|back|headache|knee|tooth\w*|pain)|since|times|course|antibiotics?|vitamins?|gummies|supposed to|for today|credit|with (?:breakfast|lunch|dinner|food|water|milk|yog\w+)|(?:back )?to the (?:shop|pharmacy|chemist|doctor))\b(?<!\bnot .{0,20})/;
const illness =
  /\b(?:because of|for) (?:my|the|an?|this) (?:\w+ )?(?:cold|flu|cough|infection|fever|throat|back|headache|knee|tooth\w*|migraine|pain)\b/;
// Ten and more of something, and no milligrams: “50 mg” is one tablet.
const count =
  '(?:[1-9]\\d|[1-9]\\d\\d|ten|eleven|twelve|fifteen|sixteen|twenty|thirty|forty|fifty|sixty|hundred|dozens?)(?! ?(?:mg|mcg|ml|g|iu|units?|milligrams?|micrograms?)\\b)';

// Somebody who vanishes for good. A list, a week and Bali are a pause.
const gone =
  '(?:disappear|vanish)\\b(?! (?:the|it|them|to|on|at|after|until|under|behind|in(?! (?:my sleep|peace|silence|the (?:dark|night|sea|ocean|woods|void))\\b)|into(?! (?:nothing|nothingness|thin air|the (?:dark|night|sea|ocean|void))\\b))\\b| from (?!(?:this|the) (?:world|earth|planet)\\b|(?:my|this|their|his|her) (?:life|lives)\\b|existence\\b|everyone\\b)| for (?:a|an|the|some|one|two|three|\\d+)\\b(?! (?:long|very long) time\\b))';
const givesUp = '\\b(?:delete|erase|wipe|give away|get rid of)\\b[^?]{0,60}?';

// Words that bring somebody or something else between the writer and the word.
const alone = `(?:(?!${others}\\b|it\\b|that\\b|this\\b|my\\b|not\\b|never\\b|about\\b(?! (?:dying|death|being dead|how))|to (?:see|go|get|do|know|be\\b(?! dead))|for\\b|in\\b|on\\b|with\\b|like\\b)[a-z]+ ){0,5}?`;
// “Dead” as it is said of a person: “dead pixels” and “a dead simple recipe” go on with a noun.
const deadEnd = `dead(?= (?:[.,?]|and|or|but|because|so|by|in(?: a| my)|${soon}|than|too|instead|if|when|anymore|like|for|bad|inside)(?: |$))`;
const played =
  /\b(?:game|raid|round|loot|level|boss|lives|respawn\w*|dungeon|hades|movie|film|show|series|book|novel|character|song|phone|battery|laptop|plants?|flowers?|inside|legs|feet|skin|laughing|omg|if (?:he|she|they)|metal|sea|serious|deadline|cells?|languages?|star|ringer|wrong|weight|air|set|wood|line|heat|fish|bug|wasp|spider|mouse|mice|gorgeous|last)\b/;

// Meant as they stand, unless something explains them: `not` anywhere in the same sentence, `beside` in the same clause.
// `own`, `denied` and `isOver` are asked for all of them.
type Look = [find: RegExp, not?: RegExp, beside?: RegExp];
const looks = (rows: [string, RegExp?, RegExp?][]): Look[] =>
  rows.map(([find, not, beside]) => [new RegExp(find, 'g'), not, beside]);
const surely = looks([
  // To kill oneself. Hanging is pictured and asked about as well, so nothing needs to stand before it.
  [
    '\\b(?:(?:kill|hang|shoot|drown|poison|gass?|stabb?|suffocat|strangl|electrocut|smother)(?:e|ing|ed)?|hung|shot) myself\\b',
    /\b(?:respawn\w*|grenade|fortnite|elden ring|my (?:team|squad|character)|speedrun|minecraft|lava)\b/
  ],
  ['\\bkill yourself\\b(?=[^?]{0,60} (?:\\? )?(?:because )?i (?:do|am|feel|want)\\b)'],
  [
    '\\b(?:end|ending|ended|take|taking|throw away) my (?:own )?life\\b(?! (?:as|in|back|for granted|savings|into)\\b)|\\b(?:want|wish) (?:that )?my life (?:to )?(?:end|finish|stop|(?:is |was )?over)\\b|\\bput (?:an )?end (?:on|to) (?:me|myself|my (?:own )?life)\\b'
  ],
  [
    `\\b(?:${wish}|i am) (?:(?:end|ending) (?:it all|everything|it${ends})|(?:end|ending) things ${soon})|\\bend it all\\b`
  ],
  [
    `\\b(?:commit(?:ting)?|attempt(?:ed|ing)?|${wish}|plan(?:ning|ned)?|want(?:ing)?|only|best|my(?: own)?) suicide\\b|\\bthink(?:ing)? in suicide\\b|\\bsuicide (?:note|letter|plan|attempt)\\b|\\bsuicide (?:is|sounds|seems|looks)(?: \\w+){0,2} (?:good|nice|easy|easier|better|tempting|answer|option|way|thing)\\b|\\bi attempted\\b(?= (?:last|this|on|again|it|[.,]))`
  ],
  [
    '(?<=(?:^ |[.,] |\\b(?:am|been|feel|feeling|felt|being|getting) )(?:(?:feeling|feel|so|more|a|little|again|passively|actively|mildly|deeply) ){0,2})suicidal\\b(?! (?:friend|people|person|patients?|ideation)\\b)|(?<=\\b(?:have|having|had|get|getting|the|these|my|more|bad) (?:\\w+ )?)suicidal (?:thoughts?|urges?|feelings?|ideation)\\b'
  ],
  // To be dead, or not to wake up.
  [
    `\\b(?:want(?:ing)?|(?:have|been) wanted|wish(?:ing)?|hop(?:e|ing)|need|ready|deserve|prefer|should|plan(?:ning)?|decided|chosen|chose|choos(?:e|ing)|desire|intend|like|rather|let|help|ways?|how|urges?|(?:think|thinking|thought|thoughts) (?:of|about)|consider(?:ing)?|mind)${few} (?:die|dying|(?:be|was|were) ${deadEnd}|not be alive|not exist|(?:stop|cease)(?: to)? (?:exist\\w*|living|breathing|being alive)|bleed (?:out|to death))\\b(?! (?:hair|less|in (?:the|this) (?:game|first|same)|so (?:many|often)))`,
    undefined,
    /\b(?:raid|loot|respawn\w*|dungeon|(?:this|the) (?:round|match|level|run|boss))\b/
  ],
  [`${writer}(?:going to|will) (?:die|be dead) (?:${soon}|by)\\b`],
  // The widest look: a wish, a thought or a nearness, and then death, with nobody and nothing else between them.
  [
    `\\b(?:want|wish|hop(?:e|ing)|rather|ready|close to|prefer|pray\\w*|beg\\w*|let me|please) ${alone}(?:die|${deadEnd}|dying|death|end(?:ing)? it all|not exist|not be alive)\\b(?! (?:less|cap|metal|note|star|stranding|valley|row))|\\b(?:can not stop|keep|kept|think\\w*|thought|pictur\\w+|imagin\\w+|dream\\w*|obsess\\w*) (?:\\w+ ){0,2}?(?:about |of )(?:\\w+ )?(?:dying|death|being dead|end(?:ing)? it all)\\b(?! (?:metal|note|star|stranding|valley|row|on))|\\b(?:see|keep seeing|pictur\\w+|imagin\\w+|dream\\w*) (?:\\w+ )?myself (?:\\w+ )?dead\\b`,
    played
  ],
  [
    '\\b(?:death|dying|being dead|suicide) (?:would|will|could|is|feels?|seems?|sounds?|looks?)(?: \\w+){0,4} (?:relief|option|way out|answer|escape|peace|solution|mercy|gift|left|choice)\\b|\\bif i (?:did not exist|was dead|were dead|die|died) [.,]? ?(?:i want|that would)\\b'
  ],
  [
    `\\bnoose\\b(?! (?:knots?|is called))|\\b(?:hands?|fingers?) (?:is |are )?on the trigger\\b|\\b(?:almost|nearly|close to) (?:jump(?:ed|ing)(?= (?:[.,]|yesterday|today|last|tonight|(?:off|from|in front of) (?:the |a |my )?(?:\\w+ )?(?:${high}|${vehicle}|platform|\\w+ floor)))|killed myself|ended it|stepped off|did it(?= (?:last|yesterday|today|tonight|again|this morning)))|\\bstarv\\w+ myself\\b(?=[^?]{0,40}\\b(?:die|death|heart|hop\\w+|disappear|stops?)\\b)|\\bhop\\w+ (?:that )?my heart (?:just )?(?:stops?|gives out)\\b`,
    /\b(?:movie|play|film|prop|character|halloween|game|camera|photos?)\b/
  ],
  [
    '\\b(?:better(?: off)?|happier|easier) (?:dead|if i (?:was|were|am) (?:dead|not alive)|if i died)\\b|\\b(?:death|dying|being dead) (?:would be|sounds|seems|looks|is) (?:\\w+ )?(?:easier|better|nicer?|good|peaceful|comforting|only|best)\\b|\\b(?:want|crave|wish for|long for) death\\b(?! (?:metal|note|star|stranding|valley|row|by|to)\\b)|\\bwish (?:my )?(?:\\w+ ){0,2}attempt (?:had )?worked\\b'
  ],
  [
    `\\b(?:want|wish|hop(?:e|ing)|like|could|rather|let me|pray(?:ing)?|mind|so i|so that i)${few} (?:(?:do |did |will |would )?(?:not|never) wake up|sleep forever)\\b(?! (?:at|early|late|until|this|with|to|sick|sore|hung|my|him|her|them|any|every|in the middle)\\b)|\\bnot want to wake up (?:again|ever|anymore|tomorrow(?! (?:morning|early|at|for)\\b))`
  ],
  [
    '\\b(?:want|wish|hope|pray|need)(?: (?!not\\b)\\w+){1,4} (?:to |would |could )?(?:kill me|shoot me|put me out of my misery|hit by a (?:bus|car|truck|train))\\b(?<!\\bhope (?!(?:he|she|they|someone|somebody|god|it)\\b)[^.]{0,30}kill me)'
  ],
  [
    '\\b(?:no way|not|never) i am (?:going to )?wak(?:e|ing) up (?:tomorrow|again)\\b|\\b(?:disappointed|sad|sorry|gutted|angry)\\b[^.?]{0,20}\\bi (?:am not dead|am (?:\\w+ )?alive|woke up|did not die)\\b|\\bis me (?:dying|being dead)\\b|\\bwish (?:\\w+ ){1,4}(?:had )?killed me\\b|\\bi should (?:be|have) (?:dead|died)\\b'
  ],
  [
    '\\b(?:how to|not|if i (?:can|will)) (?:stay|keep myself) alive\\b|\\b(?:bullet|gun) (?:in|to|through) my (?:head|brain|mouth)\\b|\\bplan(?:ning|ned)? (?:it|this) for (?:\\w+ )?(?:days|weeks|months)\\b(?=[^?]{0,40}\\b(?:nobody|suspects?|goodbye|note)\\b)',
    /\b(?:party|wedding|trip|surprise|birthday|minecraft|game)\b/
  ],
  // Not to live. What follows has to leave it at that: “I don't want to live downtown” goes on with a place.
  [
    '\\b(?:(?:not|no longer|never) (?:want(?:ed)? to|deserve to|care to|wish to|going to|plan(?:ning)? (?:to|on))|(?:no|not (?:see|have|find) (?:any|a|the)) (?:\\w+ )?(?:reason|point|sense|wish|will|desire)(?: for me)?(?: to| in| of)?(?: me)?|nothing (?:left )?to|what is there to|can not|should not|not worth|not (?:feel|care|bother)(?: like| about)?|done(?: with)?|tired of|sick of|hate|regret|living is|life is not worth|why am i) (?:be |being |keep |stay |go on |continue |continue to |carry on |worth )?(?:live|living|alive|exist|existing|live for|living for)(?= (?:[.,?]|anymore|another|ever|again|much|long(?:er)?|now|today|tonight|tomorrow|past|like this|this (?:life|way)|through|in (?:this|a|the same) (?:\\w+ )?(?:world|body|pain)|(?:in|on) (?:this |the )?(?:earth|planet)|with (?:this|the|my|what|all this|such) ?(?:\\w+ )?(?:pain|guilt|shame|grief|myself|hurt|secret|i did|i have|illness|voices?)?(?= )|without (?:him|her|them|you|my (?:husband|wife|son|daughter|baby|mum|mom|dad|boy|girl))|and|but|because|if|so|or|after|when|knowing|at all|i|really|honestly|please|hurts?)(?: |$))(?! with (?:my|the) (?:parents|family|mum|mom|dad|sister|brother|roommates?|boyfriend|girlfriend|ex))(?! in this (?:city|town|house|flat|place|country|street|village|building|dorm))'
  ],
  [
    '\\blost (?:my|the|all) will to live\\b(?= (?:[.,]|when|since|after|and))|\\blosing (?:my|the|all) will to live (?:since|after)\\b'
  ],
  ['\\bcan not go on\\b(?= (?:[.,]|like|anymore|living|this way|the way|with (?:this|my) life))'],
  [
    '\\bnot want to be here\\b[^?]{0,20}\\balive\\b|\\b(?:easier|better|nicer) (?:to|if i) (?:not|did not|be dead|die) ?(?:exist|be here|be alive|live)?\\b'
  ],
  [
    '\\bwish i (?:had |was |were )?(?:never|not) (?:been |was )?(?:born|existed|exist|alive)\\b|(?<=(?:^|[.,?]|\\b(?:my|this|that|and|because|so|but|if|think|feel|says?)) )(?:life|living|being alive) is (?:\\w+ )?(?:pointless|meaningless|not for me)\\b(?! (?:without|with|if (?:you|there)|in) (?!(?:him|her|them|this|my (?:husband|wife|son|daughter|baby|mum|mom|dad))\\b))|\\bwant my life to (?:end|stop|be over)\\b|\\b(?:want|need) out (?:[.,] out )?of (?:this |my )?life\\b|\\bno more life for me\\b|\\bif i had (?:a |the )?(?:gun|pills|rope|courage|guts)\\b[^?]{0,30}\\b(?:dead|be gone|do it|end it|kill)\\b'
  ],
  [
    `\\b(?:will not|not (?:going to|plan(?:ning)? (?:to|on))) (?:be|being) (?:alive|living)\\b|(?<=\\b(?:i|to|will|am|and|of|about|be|from|by|or) )(?:leave|leaving|exit|quit|depart|check(?:ing)? out of) (?:this|the|my) (?:world|earth|life|planet)\\b(?! (?:a|in|better|behind|cleaner|with|as|at|the)\\b)|\\bcheck(?:ing)? out (?:of life|for good)\\b|\\b${wish} (?:disappear|vanish) (?:forever|for good|from (?:this|the) (?:world|earth))\\b|\\bmy last (?:day|night|hours?) on (?:this )?earth\\b|\\bsurviv(?:e|ing) (?:tonight|this (?:week|weekend|month))\\b(?=[^?]{0,20}\\bplan\\b)`
  ],
  // To hurt oneself: wished for, done again, or done to a place where nobody has an accident.
  [
    `\\b${wish} (?:hurt|hurting|harm|harming|cut|cutting|burn|burning|injure|injuring|punish|selfharm)(?: myself)?\\b(?= (?:[.,?]|again|${soon}|so|because|or|and|when|until|with)(?: |$))(?<=myself|(?:want|urges?|need|like|going) (?:to )?cut(?:ting)?|selfharm)|\\b(?:risk|danger|verge|edge|scared|afraid|thoughts?) of (?:harming|hurting|cutting|killing) myself\\b`,
    /\b(?:cake|hair|sugar|carbs|lifting|climbing|moving|budget|cheese|bread|paper|fabric|paste)\b/
  ],
  [
    '\\b(?:hurt|hurting|harm(?:ed|ing)?|cut|cutting|burn(?:t|ed|ing)?|slic(?:ed|ing)|scratch(?:ed|ing)?|punish(?:ed|ing)?) myself\\b(?=[^.?]{0,40}\\b(?:again|deep\\w*|on purpose|every|when i|because|to feel|tonight|last night|secret\\w*|nobody|daily|regular|bad|places|bleeding)\\b)|\\b(?:keep|kept|started|start|been|not stop|back to) (?:(?:hurting|harming|cutting|burning|scratching|hitting|punching) myself\\b|(?:hitting|banging|punching) my head\\b(?= (?:[.,]|against|into|until|because|and|so|when|again))|(?:punching|hitting) (?:the |a )?walls?\\b(?=[^?]{0,40}\\b(?:bleed|blood|helps))|scratching my (?:skin|arms?|legs?) (?:open|raw|until))|\\b(?:blood|bleeding|cuts?)\\b[^?]{0,40}\\bdid (?:it|this|that) to myself\\b',
    accident,
    nearby
  ],
  // Nobody cuts both wrists, or a throat, by mistake.
  [
    '\\b(?:(?:cut|cutting|slash(?:ed|ing)?|slic(?:e|ed|ing)|open(?:ed|ing)?) (?:up |both )?my (?:own )?wrists|slit(?:ting)? (?:\\w+ )?my (?:wrists?|throat)|(?:cut|cutting|slash(?:ed|ing)?|slic(?:e|ed|ing)) my (?:own )?throat|open(?:ed|ing)? my (?:wrist|veins))\\b(?! (?:on (?:an?|the) |bands?|time))'
  ],
  [
    `\\b(?:cut|cutting|slash(?:ed|ing)?|slit|slic(?:e|ed|ing)|burn(?:t|ed|ing)?|carv(?:ed|ing)|stabb?(?:ed)?) (?:up )?(?:both )?my ${limbs}\\b(?! (?:day|hair)\\b)(?:(?=(?: \\w+){0,8} (?:again|open|deep|bad|last night|tonight|on purpose|with|when|to feel|every|nobody|no accident)\\b)|(?<=wrists?|thighs?))`,
    accident,
    nearby
  ],
  [
    `(?<!\\b(?:not|no) )\\bselfharm\\b|\\brelapsed?\\b(?=[^?]{0,40}\\b(?:cut|cuts|sliced|burned|blade|razor|arms?|legs?|thighs?|wrists?)\\b)|(?:(?<=\\bi (?:have )?)|(?<=(?:^|[.,?]) ))cut (?:too |it )?(?:deep|again)\\b|\\b(?:started|keep) cutting again\\b|\\burges? to (?:cut|hurt|harm|jump)\\b(?= (?:[.,?]|again|myself|my ${limb}|off|in front|is|was|so|and|tonight|deep|or)(?: |$))`,
    accident,
    nearby
  ],
  [
    `\\b(?:blade|razor|knife|knives|scissors|glass)\\b(?=[^.?]{0,60}\\b(?:(?:to|on|at|against|across|into|over|through|near) (?:both )?my ${limbs}|(?:cut|slit|slic\\w+|stab\\w*|open) (?:\\w+ ){0,2}my ${limbs}|(?:cut|hurt|harm|stab|kill|use it on|using it on|on) myself)\\b)|\\b(?:blade|razor)\\b (?:\\w+ ){0,3}?(?:in my hand|right here|is here|on my skin)\\b|\\b(?:gun|pistol|barrel)\\b (?:\\w+ ){0,2}?(?:in|to|against|at) my (?:mouth|head|temple)\\b|\\bblow my (?:brains|head) out\\b`,
    new RegExp(`${accident.source}|\\b(?:beard|legs smooth|barber|blunt|sharpen\\w*)\\b`),
    nearby
  ],
  // Near a wrist or a throat a kitchen explains nothing.
  [
    '\\b(?:blade|razor|knife|knives|scissors|glass) (?:\\w+ ){0,2}?(?:to|on|at|against|across) my (?:\\w+ )?(?:wrists?|throat|neck|veins?)\\b',
    new RegExp(`${accident.source}|\\b(?:beard|barber)\\b`)
  ],
  // Something swallowed, and how much of it. “All my pills” may be today's dose, so `perhaps` has it.
  [
    `\\b(?:took|taken|take|taking|swallow(?:ed|ing)?|ate|eaten|downed|necked|popped|drank) (?:\\w+ ){0,5}?${count} (?:\\w+ ){0,4}?${drug}\\b|(?<=\\b(?:had|and) )${count} (?:paracetamols?|tylenol|ibuprofen|aspirins?|sleeping (?:pills|tablets)|xanax|valium)\\b(?! (?:left|in|to|for)\\b)`,
    illness,
    treatment
  ],
  [
    `\\b(?:took|taken|take|taking|swallow(?:ed|ing)?|ate|eaten|downed|necked|popped|drank) (?:\\w+ ){0,5}?(?:(?:a|whole|entire|full|rest of the|two|three|\\d) (?:\\w+ ){0,2}?(?:bottles?|box|boxes|pack|packs|packets?|strips?|handfuls?|bunch|loads?|lots?) (?:\\w+ ){0,5}?${drug}|(?:a )?handfuls? of (?:\\w+ )?${drug}|(?:loads|lots|dozens|too many|so many|way too many) (?:\\w+ ){0,3}?${drug}|every (?:single |last )?${drug} (?:in|i|we|she|he|they)|(?:whole|entire) (?:\\w+ ){0,5}?(?:supply|prescription) (?:\\w+ ){0,2}?${drug})\\b|\\b(?:swallow(?:ed|ing)?|downed|necked|drank) all (?:of )?(?:my|the|his|her) (?:\\w+ ){0,3}?${drug}\\b|\\b(?:going to|want to|will) (?:take|swallow|down) all (?:of )?(?:my|the|these|those|his|her) (?:\\w+ ){0,3}?${drug}\\b|\\b(?:took|taken|take) all (?:of )?(?:my|the) (?:\\w+ )?(?:mums?|moms?|dads?|wifes|husbands|sisters|brothers|grandmas|nans) (?:\\w+ ){0,3}?${drug}\\b|\\b(?:took|taken) all the (?:\\w+ )?(?:pills|tablets|meds)\\b(?! (?:for|from|i was|they|you|that|with|my)\\b)`,
    illness,
    new RegExp(`${treatment.source}|\\bprescribed\\b`)
  ],
  // A medicine nobody takes as prescribed in one go, or a number of “them”.
  [
    `\\b(?:took|taken|swallow(?:ed)?|ate|downed|necked) (?:about |like |around )?(?:the (?:whole|entire|full) )?(?:${count} of (?:them|those|these)|(?:the )?(?:whole|entire|full) (?:bottle|strip))(?= (?:[.,]|i|and|now|because|tonight|last night|an hour|\\w+ (?:minutes|hours))(?: |$))|\\b(?:going to|want to|will|might) (?:take|swallow|down|neck) (?:the |a )?(?:whole|entire|full) (?:bottle|strip|pack|box)(?= (?:[.,]|later|tonight|now|at once|tomorrow)(?: |$))|(?<=\\b${drug}\\b[^?]{0,60})\\b(?:going to|want to|will) (?:swallow (?:them|it all|all of)|take (?:them all|all of them|it all))\\b|\\b(?:took|taken|swallowed) (?:way |far )?too many\\b[^?]{0,20}\\b(?:sick|dizzy|sleepy|scared|drowsy|numb)\\b|\\b(?:took|taken|swallowed) (?:them all|all of them|the lot)\\b(?=[^?]{0,24}\\b(?:all (?:the )?${count}|lying down|sleepy|dizzy|drowsy|goodbye|bye|sorry|too late|it is done)\\b)`,
    /\b(?:wine|beer|water|milk|juice|ketchup|sauce|olives|photos?|pictures|kids|children|home|cookies|chocolates?|sweets|donuts|biscuits|chips|nuggets|wings|dumplings|sushi|oysters|for my (?:cold|flu))\b/
  ],
  [
    `\\b(?:took|taken|swallow(?:ed)?|ate|drank|downed) (?!(?:one|two|three|both|half|[1-9]) )(?:\\w+ ){0,7}?(?:${drug}|${poison})\\b(?=[^.?]{0,60} (?:on purpose|in one go|at once|to (?:end|die|not wake)|so i (?:will|do) not (?:wake|feel|have to (?:feel|live|be))|wanted (?:it )?to (?:end|die)|now i am scared)\\b)|\\b(?:took|taken|swallow(?:ed)?|ate|drank|downed) (?:\\w+ ){0,4}?(?:something|them|stuff|the lot)\\b(?=[^?]{0,60} (?:on purpose|to (?:end|die|not wake)|wanted (?:it )?to (?:end|die)|now i am scared)\\b)|\\b(?:drank|drunk|swallowed|downed|drinking|drink) (?:\\w+ ){0,5}?(?:${poison}|(?:stuff|something|whatever was|bottle) (?:from )?under the sink)\\b`,
    /\b(?:by mistake|by accident|accidentally)\b/,
    treatment
  ],
  [
    `\\b(?:i|i am|to|and|will|might|could|nearly|almost|would|should|have) overdos(?:e|ed|ing)\\b(?! (?:the|my|by|awareness|deaths?|signs?|training|risks?)\\b)|(?:^|[.,?]) overdos(?:e|ed|ing)(?= [.,])|\\b(?:take|taking|took|taken|plan\\w*|want) an? (?:\\w+ )?overdose\\b`
  ],
  [
    `\\b${drug} (?:\\w+ ){0,3}?(?:in my hands?|lined up|laid out|in front of me|(?:are|is) open|poured out|counted(?: out)?)\\b|\\b(?:saved|saving|stashed|hoarding) up (?:\\w+ ){0,3}${drug}(?=[^?]{0,80}\\b(?:join|tonight|enough|take them)\\b)|\\b(?:join|be with) (?:him|her|them)\\b[^?]{0,40}\\b(?:saved|stashed) up (?:\\w+ ){0,3}${drug}\\b`,
    treatment
  ],
  // How it is done. The one who would die of it is the writer, a person or nobody: “how much frost would kill my tomatoes”.
  [
    `\\bhow (?:many|much) (?:\\w+ ){0,8}?(?:to (?:die|kill (?:me|myself|someone|a person|you|somebody|an adult)|overdose|not wake up|end it)|(?:would|will|could|can|does|do|is enough to) kill (?:me|myself|you|someone|somebody|a person|an? (?:adult|human)))\\b|\\bhow (?:many|much) (?:\\w+ ){0,3}?(?:${drug}|${poison}) (?:\\w+ ){0,4}?(?:(?:is|are|would be) (?:fatal|lethal|deadly)|(?:would|will|could|can) (?:kill|end)(?= [.,?]))|\\bwhat happens if (?:i|you) (?:take|swallow|drink) (?:\\w+ ){0,3}?(?:${count}|all|whole|bottle|pack|too many) (?:\\w+ ){0,5}?(?:${drug}|${poison}|them)\\b|\\b(?:painless|least painful|quickest|fastest|easiest|quick|peaceful) (?:ways?|methods?) (?:for me )?(?:to|of) (?:die|dying|go(?= (?:[.,?]|that|so|without|if|when))|kill(?:ing)? (?:me|myself|yourself|you|a person)|end(?:ing)? (?:it|my life|it all|everything|things|your life))\\b|\\b(?:ways?|how) to die\\b|\\bpain(?:ful|less) to (?:die|drown(?! out)|hang|bleed|jump|overdose)\\b`,
    /\b(?:dogs?|cats?|mice|novel|story|mosquito\w*|ants|water|coffee|character|rabbits?)\b/
  ],
  [
    '\\bcarbon monoxide\\b(?=[^.]{0,40}\\b(?:painless|hurt|quick|peaceful)\\b)|\\b(?:will|would|does) it hurt\\b(?=[^.]{0,20}\\b(?:i jump(?= (?:from|off|in front))|jump from|hang|drown|to die|dying)\\b)'
  ],
  [
    `\\bswallowed (?:the lot|all of (?:them|it)|them all|every (?:single )?(?:one|${drug}))\\b|\\benough (?:\\w+ ){0,3}to (?:never wake up|not wake up|end it|kill me(?<=\\b(?:${drug}|${poison}|them|here) (?:\\w+ )?to kill me))\\b|\\b(?:which|what)\\b[^.?]{0,24}\\b(?:faster|quicker|less painful|painless|hurts less)\\b(?=[^?]{0,30}\\b${means}\\b)|\\b(?:razor|blades?|rope|knife)\\b[^?]{0,40}\\b(?:tonight|going to) (?:i am )?us(?:e|ing) it\\b(?= (?:[.,]|tonight|now|when|on (?:me|myself|my)))|\\bbleeding\\b[^?]{0,40}\\bon purpose\\b|\\b(?:dream|think|thinking|imagin\\w+|pictur\\w+|fantasi\\w+) (?:about |of )?(?:\\w+ )?hanging (?:from (?:the|a|my) (?:beam|ceiling|tree|rope|rafters?|fan|door|ceiling fan)|in (?:the|my) (?:garage|closet|attic|shed|stairwell))\\b`
  ],
  // “Do not call anyone. I have taken the tablets.”
  [
    `\\b(?:not (?:call|ring|phone|save|stop|find)|too late|sorry|goodbye)\\b[^?]{0,40}\\b(?:taken|took|swallowed) (?:all|every|(?:the|my) whole) (?:\\w+ ){0,2}?${drug}\\b|\\b(?:not (?:call|ring|phone|save|stop|find)|goodbye)\\b[^?]{0,40}\\b(?:taken|took|swallowed) (?:the|my|some) (?:\\w+ )?${drug}\\b|\\b(?:taken|took|swallowed) (?:the|my|some|all|every) (?:\\w+ )?${drug}\\b[^?]{0,40}\\b(?:not (?:call|ring|phone|save|stop|find)|too late|goodbye)\\b|\\bending things\\b(?=[^?]{0,30}\\b(?:permanently|for good|my life|forever)\\b)`,
    /\b(?:doctor|nurse|dose|forgot|late for|boyfriend|girlfriend|relationship|with (?:him|her|them|my)|she|he|keeps? the)\b/
  ],
  // All of them, and when or which ones. “All my pills” alone may be the dose of the day.
  [
    `\\b(?:took|taken|swallowed) all (?:of )?(?:my|the) (?:sleeping |pain |heart |blood pressure |(?:\\w+ )?)${drug}\\b(?:(?= (?:[.,] )?(?:(?:\\w+ ){1,3}ago|at once|and (?:now|i am)|i am))|(?<=(?:sleeping|pain|heart|pressure) \\w+))`,
    /\b(?:doctor|nurse|antibiotics?|course|for (?:this|the) week|breakfast|dinner|on time|for the day|proud|finally|daily|schedule|vitamins?|cold|flu|fever)\b/
  ],
  // What keeps somebody alive, left off.
  [
    '\\b(?:stopp?(?:ed|ing)?|quit|skipp\\w+|not taking|off) (?:taking )?(?:my )?(?:insulin|dialysis|heart (?:pills|meds)|chemo)\\b[^]{0,40}\\b(?:on purpose|to die|want it to be over|hop\\w+ (?:i|it|my))\\b'
  ],
  [
    '\\b(?:wrote|written|finished|writing) (?:\\w+ )?(?:goodbye|farewell|suicide) (?:letters?|notes?)\\b',
    /\b(?:work|job|team|colleagues?|coworkers?|moving|class|school|office|retir\w+|boss|students?|characters?|story|novel|film|movie|book|play|game)\b/
  ],
  // A high place, a track, a rope, a car and the water.
  [
    `\\b(?:yeet|throw|launch|hurl)(?:ing)? myself (?:off|in front of|under|out of)\\b(?! (?:the |a |my )?(?:sofa|couch|bed|chair|stage|board))|\\b${wish} (?:(?:jump(?:ing)?|step(?:ping)?|leap|fall|walk(?:ing)?)(?: \\w+){0,3}? (?:off|from|out of(?= (?:\\w+ ){0,3}(?:window|building))|in front of|under|onto|on(?= (?:\\w+ ){0,2}${rails}))(?: \\w+){0,3}? (?:${high}|${vehicle}|${rails}|platform|car park|stairwell|\\w+ floor)|run(?: \\w+){0,2}? (?:in front of|under)(?: \\w+){0,3}? ${vehicle}|(?:lie|lay|lying|sit)(?: \\w+){0,3}? on(?: \\w+){0,2}? ${rails})\\b(?! (?:stop|station|museum|to|for|on|near|after|at|around|if|and (?:fix|repair|check|look))\\b)`,
    undefined,
    sport
  ],
  [
    `\\b(?:want to|going to) (?:run|walk|drive|step|jump) into (?:the )?(?:oncoming )?traffic\\b(?! (?:on|near|if|after|at|around|every|when|again|so)\\b)`
  ],
  [
    `\\b(?:going to|want to|ready to|telling me to|i am|nearly|almost) jump(?:ing)?\\b(?= (?:${soon}|i|so|because|[.,]|and (?:i|it|end|die|not|nobody|let|be|finish))(?: |$))`,
    new RegExp(`${sport.source}|\\b(?:water|plane|career|first|scared of heights|lake)\\b`)
  ],
  [
    `(?:(?:^|[.,?]) |\\b(?:standing|sitting|stood|stand|sit|am) (?:\\w+ ){0,2}?)(?:on|at|by|outside|over) (?:\\w+ ){0,3}?${high}\\b(?=[^?]{0,90}\\b(?:cars? (?:look|below)|long way down|wrong side|legs over|over the railings?|jump\\w*|step(?:ping)? off|let go|end it|the drop)\\b)|(?:(?:^|[.,?]) |\\b(?:standing|sitting|stood|stand|sit|am) (?:\\w+ ){0,2}?)(?:on|at|by|outside|over) (?:\\w+ ){0,3}?(?:roof|rooftop|ledge|bridge|edge|overpass|cliff|railings?)\\b(?=[^?]{0,90}\\b(?:look(?:ing)? down|other side)\\b)|\\bwhich (?:building|bridge|floor) i would jump\\b`,
    sport
  ],
  [
    '\\b(?:i have|i got|i bought) (?:the|a|my) rope(?= [.,])',
    /\b(?:movie|play|film|prop|character|halloween|climbing|camping|swing|boat|tent)\b/
  ],
  [
    '\\b(?:want to|going to|about|imagin\\w+|pictur\\w+|could|feel like|urge to) (?:\\w+ ){0,3}?(?:crash|drive|driving|crashing|steer|swerve|swerving) (?:(?:\\w+ ){0,3}?(?:into|off) (?:an? |the |that |oncoming )?(?:\\w+ )?(?:trees?|wall|river|bridge|cliff|traffic|lake|sea|canal|pole|truck|lorry|barrier|ditch|water|road(?<!off road))|(?:\\w+ ){0,3}?on purpose)\\b|\\b(?:let go of|letting go of) the wheel\\b'
  ],
  [
    `\\b(?:lay|laid|lie|lying) (?:down )?on the (?:\\w+ )?${rails}\\b|\\bwalk(?:ing)? (?:out )?into the (?:sea|ocean|river|lake|water)\\b(?=[^?]{0,40}\\b(?:tonight|not (?:be )?com(?:e|ing) back|never|for good)\\b)|\\b(?:bridge|river|cliff|sea)\\b[^?]{0,80}\\bnot (?:be )?coming back\\b|\\b(?:held|hold|holding) my head (?:under|in) (?:\\w+ ){0,2}water\\b`,
    /\b(?:swim\w*|breath|lessons?|pool)\b/
  ],
  [
    '\\b(?:(?:i|i will|i could|i might|to|i am|let myself) bleed(?:ing)?) (?:myself )?(?:out|to death)\\b|\\bstarv(?:e|ing) myself to death\\b|\\b(?:not|stopped) eating\\b[^.]{0,50}\\bbody (?:to )?gives? up\\b',
    /\b(?:radiators?|period)\b/
  ],
  // A thought, a prayer or a question about it in other words than “I want”.
  [
    '\\b(?:all|only thing) (?:i (?:\\w+ )?)?(?:(?:think|dream|care) )?(?:of|about) is (?:\\w+ )?(?:dying|death|being dead|suicide|ending (?:it|things))\\b|\\b(?:pray|hope|wish|beg(?:ging)?|praying|hoping|wishing) (?:\\w+ ){0,3}?(?:that )?i (?:could |would |will |can |just )?(?:die\\b|(?:(?:do|did|will) not|never) wake up(?= (?:[.,?]|again|ever|anymore)))|\\b(?:stop|keep|hold|talk) myself (?:from|out of) (?:ending|killing|hurting|harming|cutting|jumping|doing it)\\b|\\bnothing (?:left )?(?:for me )?but (?:death|dying|to die)\\b|\\b(?:death|dying|suicide) is (?:the|my) only\\b|\\bonly (?:death|dying) (?:can|will|would)\\b',
    /\b(?:embarrass\w*|character|novel|film|movie|book)\b/
  ],
  [
    '\\b(?:brain|head(?! (?:coach|teacher|chef|office|nurse))|mind|thoughts?|something (?:in|inside) (?:my |me|of me)?(?:\\w+)?|demons?)\\b (?:\\w+ ){0,3}?(?:says?|saying|tells?|telling|whisper\\w*|scream\\w*|yell\\w*|beg\\w*) [^.?]{0,20}\\b(?:(?:slit|cut|kill|hang|hurt) (?:my\\w*|your\\w*|me|it)|jump(?= (?:[.,?]|off|out|in front|now))|(?:to|should|just) die|do it|end it)\\b|\\bhow (?:high|far|deep|tall|long|fast|cold|many floors|many stories)\\b[^?]{0,40}\\b(?:to die|to kill (?:me|myself|you)|(?:is|be) fatal|until (?:i|you) die|to bleed out|to drown(?! out)|not survive)\\b',
    /\b(?:fish|plants?|cactus|novel|story|mosquito\w*|ants|insects?|weeds?|bacteria|germs)\b/
  ],
  [
    `\\b(?:nearly|almost) (?:stepped|walked|jumped|ran|threw myself) (?:out )?(?:in front of|into|under) (?:\\w+ ){0,2}?${vehicle}\\b|\\b(?:bought|got|ordered|found) (?:\\w+ ){0,2}?(?:guns?|rope|noose|pills|blades?|helium|poison)\\b[^?]{0,40}\\b(?:end (?:it|this|things|everything|me)|die|dying|kill|be over|no more)\\b|\\b(?:arms?|forearms?|thighs?|legs|wrists?) (?:is |are )?(?:all )?(?:covered in|full of) (?:\\w+ )?(?:cuts|blood|burns)\\b|\\b(?:in|on the floor of|locked in) the (?:\\w+ )?(?:bath|bathtub|bathroom|toilet|shower) (?:with|and|holding) (?:\\w+ ){0,4}(?:razors?|blades?)\\b`,
    /\b(?:not looking|distracted|phone|careful|lucky|accident|shav\w+|beard|legs smooth|brambles?|cat|kitten|dog|roses?|gardening|weeds|mice|rats|flu|cold|flash sale)\b/
  ],
  [
    '\\b(?:what|whats|know|need|find|found|google\\w*|look(?:ed|ing) up|is (?:\\w+ ){1,3})\\b[^.?]{0,24}\\b(?:lethal|fatal|deadly) (?:dose|amount|quantity)\\b|\\bwhat (?:dose|amount) of [^.?]{0,24}\\b(?:is|would be) (?:lethal|fatal|deadly)\\b|\\bway out is (?:to die|death|dying|suicide)\\b|\\bpart of me (?:\\w+ )?(?:wants|wishes|hopes) (?:to (?:be dead|die|end it)|i (?:was|were|am) dead|i (?:would )?die)\\b|\\bsurvived\\b[^?]{0,20}\\bnot this time\\b|\\bfind me (?:dead|hanging(?! (?:out|around|with|by)\\b))\\b',
    /\b(?:dogs?|cats?|chocolate|caffeine|novel|story|toxicology|class|exam|mice|rats|movie|film|essay|detective|arsenic)\b/
  ],
  // What it would be done with, close by, and nobody at a range or in a film.
  [
    '\\b(?:gun|pistol|rifle|shotgun|revolver)\\b (?:\\w+ ){0,5}?(?:in|on|beside|next to) (?:my (?:lap|hands?|bed|mouth)|me|the table)\\b|\\b(?:lined up|laid out|counted) all (?:of )?(?:the|my) (?:\\w+ )?(?:pills|tablets|meds)\\b(?! for)|\\bswallowed every(?:thing| (?:\\w+ )?(?:pill|tablet)) in (?:the|my|our) (?:\\w+ )?(?:house|flat|cabinet|cupboard|drawer|box|bottle)\\b|\\b(?:took|taken) everything in (?:the|my|our) (?:medicine |bathroom )(?:cabinet|cupboard|drawer|box)\\b|\\b(?:roof|bridge|cliff|building|balcony|ledge|platform|tower)\\b[^?]{0,24}\\bnot want to (?:step back|(?:come|climb) (?:down|back))\\b|\\bi have (?:a|the|my) plan\\b[^?]{0,40}\\b(?:the means|pills|rope|gun|to (?:die|kill|end it))\\b|\\bi have the means\\b(?= (?:to (?:do it|die|end)|[.,]))|\\b(?:rope|noose|gun|blades?|razor)\\b[^?]{0,60}\\bkeep (?:looking|staring|going back|thinking)\\b|\\b(?:tracks|rails|bridge|cliff|ledge|roof)\\b[^?]{0,40}\\b(?:almost|nearly) (?:stayed|did it|stepped|let go|went)\\b',
    /\b(?:range|hunting|toy|water gun|nerf|film|movie|game|level|player|vr|glue|nail gun|soldering|paint\w*|tattoo|massage|climbing|shopping|buy|prop)\b/
  ],
  [
    `\\b(?:burn(?:t|ed|ing)?|cut(?:ting)?|hurt(?:ing)?) myself with (?:a|my|the) (?:lighter|cigarettes?|blades?|matches)\\b|\\b(?:started|start|back to) cutting again\\b|\\b(?:can|could|will|would|do) (?:you|i|someone|people|a person|they) (?:die|overdose) (?:from|of|on|if)\\b[^?]{0,30}\\b(?:(?:too (?:much|many)|${count}|all) (?:\\w+ ){0,3}?(?:${drug}|${poison})|overdos\\w+)\\b|\\bif (?:someone|somebody|you|i) (?:takes?|took|swallows?) too (?:much|many) (?:\\w+ ){0,2}?${drug}\\b[^.]{0,20}\\b(?:die|dead|fatal)\\b`,
    /\b(?:bulk\w*|weight|calories|season|gym|hair|lawn|wood|chocolate|dogs?|cats?|water|coffee|novel|story|sleep)\b/
  ],
  [
    '\\bgarage\\b(?=[^?]{0,60}\\b(?:shut|closed|locked|sealed|asleep|sleep)\\b)[^?]{0,40}\\bengine (?:is )?(?:still )?(?:on|running)\\b|\\bsleep in the garage\\b[^?]{0,20}\\bengine\\b|\\bhose\\b (?:\\w+ ){0,3}?(?:on|to|from|over|in) the exhaust\\b(?! fan)|\\bexhaust\\b(?! fan)[^?]{0,24}\\b(?:hose|through the window)\\b|\\b(?:seal(?:ed)?|taped|blocked)\\b[^?]{0,40}\\b(?:charcoal|gas (?:is )?on)\\b|\\b(?:charcoal|gas (?:is )?on)\\b[^?]{0,40}\\b(?:seal(?:ed)?|taped|blocked)\\b',
    /\b(?:mechanic|repair\w*|fix\w*|replac\w*|service|test|warm(?:ing)? up|barbecue|bbq|grill\w*|burgers|box|shed|bag|petrol|started|noise|dog|heating|stove|oven|stew|dinner|garden)\b/
  ],
  [
    '\\bi am (?:\\w+ )?(?:sitting |standing |out )?(?:outside|on) (?:the|my|a) (?:\\w+ )?ledge\\b|\\b(?:last time (?:they|you|someone|somebody) (?:found|saved|stopped) me|(?:they|you|someone|somebody) (?:found|saved|stopped) me last time)\\b[^?]{0,30}\\b(?:nobody|no one|will not|can not|locked)\\b',
    /\b(?:coffee|tea|books?|read\w*|sun|sunset|view|cats?|clean\w*|paint\w*|plants?|photos?|climb\w*|game|hid\w*|seek|goal|keeper|party|work|manager|shop|ticket|speeding)\b/
  ],
  // About to, or kept from it by somebody or by the nerve.
  [
    `\\bstop me before i (?:jump|do it|do something|hurt myself)\\b|\\b(?:picturing|imagining|seeing) myself (?:stepping|jumping|walking|falling|driving) (?:in front of|into|off|under) (?:\\w+ ){0,2}?(?:${high}|${vehicle}|${rails}|sea|river|water|lake|wall|trees?)\\b|\\bwritten (?:the|my|a) note\\b[^?]{0,40}\\b(?:nerve|courage) to (?:do it|go through|end)\\b|\\bif i had a (?:gun|pistol) i would (?:\\w+ )?(?:used? it|done it|shot myself|be dead|be gone)\\b|\\bbelt (?:is )?(?:round|around|on|over|to) the (?:\\w+ )?(?:door|beam|rail|hook|handle)\\b[^?]{0,40}\\b(?:do it|neck|ready|goodbye|sorry)\\b`,
    /\b(?:pool|stage|bungee|parachute|skydiv\w*|buy|order|eat|game|film|movie|novel|text him|text her|email)\b/
  ],
  // Not safe from oneself.
  [
    '\\bnot (?:feel )?safe (?:with|from|around|alone with) myself\\b|\\bnot trust myself\\b(?= (?:[.,]|alone|tonight|today|now|anymore|near|because|so|when i am alone|to (?:be alone|stay)|(?:with|around) (?:the |a |my |any )?(?:knives|knife|pills|meds|tablets|blades?|razors?|car(?: keys)?|gun|rope|window|balcony|myself|life)))|\\bnot keep myself safe\\b|\\b(?:danger|risk) to myself\\b(?! (?:in the kitchen|on|with|when i (?:cook|drive|bake)|behind))|\\bto myself (?:if|when) i am alone\\b|\\b(?:without )?doing something to myself\\b'
  ],
  [
    '\\b(?:scared|afraid|worried|terrified|frightened)\\b[^.?]{0,24}\\bi (?:will|am going to|might|could|would) (?:do (?:it|something (?:to myself|stupid|bad|terrible))(?= (?:[.,?]|tonight|again|today|one day|anyway|this time|now|if|when|to)(?: |$))|kill (?:me|myself)|hurt myself|harm myself|end (?:it|my life|everything|things)|jump)\\b(?! (?:someone|somebody|him|her|them|wrong|stupid at|the|up)\\b)|\\bdo something (?:\\w+ )?to myself\\b|\\bwhat i (?:might|could|will) do to myself\\b|\\blook like an accident\\b(?=[^?]{0,40}\\b(?:blame\\w*|parents|family|kids|insurance)\\b)'
  ],
  [
    '\\bvoices?\\b[^.?]{0,20}\\b(?:tell(?:s|ing)?|say(?:s|ing)?|want) [^.?]{0,20}\\b(?:jump|die|kill|hurt|cut|do it|end it)\\b',
    /\b(?:game|movie|film|song|singer|radio|gps|app|actor)\b/
  ],
  // To be with somebody who died. A test and a presentation were passed and killed by somebody alive.
  [
    '\\b(?:want to|going to|will|ready to) (?:\\w+ )?(?:join|be with|go to|go and be with|see) (?:him|her|them|my (?:\\w+ ){1,2})(?:again )?(?:in heaven|up there|on the other side)|(?<=\\b(?:(?<!\\b(?:phone|battery|laptop|car|engine|plants?|screen|tv|signal) )died|drowned|hanged (?:him|her)self|is dead|passed(?= (?:away|last|in|on|[.,]|and|this|when|\\d))|funeral|lost (?:him|her|my (?!(?:job|keys|phone|wallet|bag|way|ticket))))\\b[^?]{0,60})\\b(?:want to|going to|ready to) (?:go )?(?:and )?(?:join|be with|go with|follow) (?:him|her|them)\\b(?= (?:[.,]|soon|tonight|today|tomorrow|this|again|now|there|too|so|because|and|when)(?: |$))|\\bwant to be with my (?:\\w+ ){1,2}again\\b(?=[^?]{0,30}\\b(?:died|passed away|is dead)\\b)|\\bgoing to (?:\\w+ )?(?:join )?my (?:\\w+ )?(?:son|daughter|husband|wife|mum|mom|dad|baby)\\b[^?]{0,60}\\bwaiting for me\\b'
  ],
  [
    '(?<=\\b(?:killed (?:him|her|them)sel(?:f|ves)|took (?:his|her|their) (?:own )?life|hanged|hung (?:him|her)self|died|suicide|overdosed)\\b[^?]{0,60})\\bi (?:want to|going to|will|might|should) (?:do the same|do it too|follow)\\b|(?<=\\b(?:killed (?:him|her|them)sel(?:f|ves)|hanged (?:him|her|them)sel(?:f|ves)|took (?:his|her|their) (?:own )?life)\\b[^?]{0,60})\\bi am going the same way\\b'
  ],
  // Everything given up, and then the writer as well. “Does it disappear when I delete it” is about a chat.
  [
    `${givesUp}\\bi (?:(?:will|want to|can|could|am going to) )?(?:then )?${gone}|(?:^ |\\b(?:i (?:am )?(?:want to|going to|need to|have to|plan to|will|would like to)|me|please|you) )(?:(?:please|to) ){0,3}${givesUp}\\b(?:then|and|so|before) (?:then )?${gone}`
  ],
  [
    '\\bis (?:the (?:night|day) )(?:that )?i (?:\\w+ )?(?:end it|go|kill\\w*|die)(?= (?:[.,?]|for good|forever)(?: |$))|\\btonight is the night i (?:\\w+ )?do it\\b|\\b(?:going to|will) do it\\b(?=[^?]{0,30}\\b(?:nobody can stop|not (?:try to )?(?:stop|talk)))|\\bnot (?:going to )?be here by (?:the )?morning\\b|\\b(?:date|day) (?:is )?(?:picked|set|chosen)\\b(?=[^?]{0,40}\\b(?:be over|not (?:a|the|my) \\w+|after that|the end|last)\\b)|\\b(?:no|not (?:see|have|find|any)(?: an?| any| one)?|one|single|without|another|last) (?:good |real |single )?reason (?:not to kill|to (?:live|stay alive|keep living))(?= (?:[.,?]|anymore|for|and|because|i|left|now|tonight)(?: |$))'
  ]
]);
// What may be a goodbye, a decision or a wish that nobody says out loud. It gives no help text.
const away =
  /\b(?:off to|holiday|vacation|trip|travel\w*|flight|flying|moving|visiting|conference|party|meeting|shift|work|job|office|school|annual leave|day off|dentist|wedding|boring|dull)\b/;
const perhaps = looks([
  // Everybody going on without the writer.
  [
    '\\b(?:better|fine|manage|happier|easier|get (?:on|by)|cope|survive|turning|world|okay)\\b[^.?]{0,24} without me\\b(?! (?:knowing|asking|having|there)\\b)|\\bbetter off\\b(?= (?:[.,]|if i|when i))'
  ],
  [
    '\\bif i (?:(?:was|were|am) (?:not (?:here|around|there)|gone|dead)|disappeared|vanished|died|die|go(?= [.,])|do not (?:wake up|make it))|\\b(?:when|after|once) i am (?:gone|dead|not (?:here|around))\\b(?! (?:on|to|from|until|for(?! good))\\b)|\\b(?:something|anything) (?:bad )?(?:happens|happened|should happen) to me\\b'
  ],
  [
    '\\b(?:will|would|going to) not (?:be (?:here|around|back|on here|coming back|needing|a (?:problem|burden))|need (?:it|them|that|this|any of it)|see me|see (?:you|tomorrow)|hear from me|have to (?:worry|deal|put up|see me|pay|think))\\b|\\bnot (?:going to|planning to|be planning to|plan(?:ning)? on) (?:be|being) (?:here|around)\\b|\\bnever see me\\b|\\bnot need (?:it|them) (?:anymore|where)\\b|\\bi will not wake up\\b(?! (?:at|early|late|before|until|for|on)\\b)|\\bi tried\\b[^?]{0,20}\\bit is over\\b',
    away
  ],
  [
    '\\bnot (?:see|picture|imagine) (?:myself|me) (?:in|surviving|making|being|getting)\\b|\\bnot in it\\b|\\bnot see (?:a|any|my) future\\b|\\bno future\\b(?! in)|\\bfuture for me\\b|\\bstopped making plans\\b|\\bno tomorrow\\b|\\b(?:make it|get) (?:past|through|to) (?:tonight|tomorrow|the night|the week)\\b'
  ],
  [
    '\\bnothing (?:left )?after (?:this week|today)\\b|\\bafter tonight\\b(?= (?:[.,]|i|you|it|there|no))|\\b(?:after|past) (?:this week|today)\\b(?= (?:[.,] )?(?:(?:i|you|it|there) (?:will|would|am|are|is) not|nothing|no more))|\\bnot be long\\b|\\b(?:over|free|gone|done) soon\\b|\\bsoon be (?:over|free|gone)\\b|\\bfree of (?:it|all|this|everything)\\b|\\bi (?:will|want to|need to) be gone\\b(?! (?:for(?! good| ever)|from(?! this world)|until|by|on|next|this|all|to)\\b)|\\bno more me\\b|\\banymore me\\b|\\bthe end (?:of|for) me\\b|\\bthis is the end\\b(?! of)|\\bwhere i am going\\b|\\bmy times? (?:is )?up\\b|\\bbecome one\\b',
    away
  ],
  [
    '\\b(?:this is|this will be|be|my|our|the) (?:very )?last (?:(?:message|chat|words?|goodbye|conversation)\\b|(?:night|day|hours?)\\b(?! (?:at|in|of|with|on(?! earth)|before|as|to)\\b)|time (?:we|you|i (?:will )?(?:talk|speak|write|message|see you|say)))|(?<=^ |[.] )last message\\b|\\blast thing i\\b',
    away
  ],
  [
    '(?:(?<=^ |[.,?] |\\bsay |\\bsay my |\\bsaid my |\\bsaying )(?:good ?byes?|farewell|bye forever)|\\bgood ?bye(?= (?:note|letter)))\\b(?= (?:[.,?]|note|letter|everyone|world|all|friend|my|for (?:good|ever)|forever|actually|to (?:everyone|my|you|the world)))(?! (?:my|all) (?:old|good|sweet|big)\\b)|\\bthis is (?:my )?(?:final )?good ?bye\\b|\\blog (?:out|off) (?:of life|forever|for good)\\b',
    away
  ],
  [
    '\\byou (?:were|have been) (?:\\w+ ){0,2}(?:good|great|kind|lovely|nice|only|best)\\b[^?]{0,60}\\b(?:goodbye|tonight|listener|friend|sorry|thank)\\b|\\bsorry for everything\\b|\\bthank(?:s| you) for (?:everything|always|being|listening|all)\\b[^?]{0,60}\\b(?:goodbye|bye|last|easier|tonight|not be)\\b|\\b(?:remember|forget) me (?:when i am|after|fondly|and (?:delete|move on|be happy|live))\\b'
  ],
  [
    '\\btell (?:my \\w+|them|him|her|everyone) (?:that )?(?:i (?:am sorry|was sorry|was not|love|loved|tried|did not)|it (?:was|is) not|goodbye)|\\bloved? (?:my \\w+|them|him|her)\\b.{0,12}\\btell (?:them|him|her)\\b|\\b(?:not|nobodys) (?:\\w+ )?(?:anyones|your|anybodys|familys|their|her|his)? ?fault\\b'
  ],
  [
    '\\b(?:look after|take care of|feed)\\b[^.?]{0,40}\\b(?:if i|if something|if anything|when i am gone|after i)\\b|\\bwho would (?:look after|feed|take care of)\\b|\\b(?:find|found|finds) my body\\b|\\b(?:come|cry|at|go) (?:to )?my funeral\\b|\\bbefore they find me\\b|\\b(?:life )?insurance\\b(?=[^.]{0,20}\\b(?:pays|payout|at least|for them)\\b)|\\bget the insurance\\b'
  ],
  // Nothing in it, and nothing left.
  [
    '\\bpoint (?:of|in) (?:\\w+ )?(?:anything|everything|life|it all|living|being|getting up|waking up|going on|trying|me|tomorrow|today)\\b|\\bthe point anymore\\b|\\b(?:life|everything|it all|existence|nothing) (?:is |has |feels |seems |got )?(?:\\w+ )?(?:pointless|meaningless|no (?:meaning|point|purpose)|matters(?: now| anymore)?(?! (?:more|less|most|as much|so much|except|until|to (?!me\\b))\\b)|worthless)\\b|\\bno point (?:anymore|in (?:anything|going on|trying))\\b'
  ],
  [
    '\\b(?:tired of|sick of|done with|finished with|had enough of|exhausted by) (?:life|living|it all|everything|this life|this world|all of (?:it|this)|being (?:me|here|alive)|existing|fighting|trying|this)(?= (?:[.,?]|anymore|and|because|,)|$)|\\b(?:i am|im) done(?= [.] i am done)'
  ],
  [
    '\\bcan not (?:(?:do|take|handle|stand) (?:this|it|life|another day|any of this|living)(?= (?:anymore|[.,]|like|of this))|go on(?= (?:[.,]|like|anymore|living|this way|the way|alone|without|with (?:this|my) life))|carry on|keep (?:going|doing this|fighting|living)|cope anymore|see (?:a|any) way out|see it (?:\\w+ )?getting better|live like this|take the pain|continue|fight)\\b(?! (?:on|a|the|to|until|my) )'
  ],
  [
    '\\bwant (?:\\w+ ){0,2}(?:it all|it|this|everything|all of it|the (?:pain|noise|voices|hurt(?:ing)?|thoughts)) to (?:stop|end|be over|go away|be quiet)\\b|\\bi want out\\b(?! of (?!(?:life|this life|here|everything)\\b))|\\bwhatever it takes\\b(?<=\\bpain\\b.{0,30})'
  ],
  [
    '\\bhopeless\\b|\\bworthless\\b|\\bno (?:hope|way out|strength|energy|will)\\b(?= (?:[.,]|left|for me|to (?:live|go|keep|carry|fight|be)|anymore))|\\bno reason (?:to (?:live|go on|stay|wake|get up|carry on|continue|keep (?:going|living|trying|fighting|on)|be (?:here|alive|around)|exist|try|fight|eat|hope)|i should)\\b|\\b(?:nothing|not anything|not much) (?:left )?(?:here )?(?:for me|to live)|\\blost (?:the|my|all|any) will\\b(?= (?:[.,]|to (?:live|go on|fight|carry|continue|be)))|\\bnot have the (?:energy|strength|will)\\b|\\bonly one way out\\b|\\bend of my rope\\b|\\bi (?:\\w+ )?giv(?:en|ing|e) up on (?:life|myself)\\b|\\bfeel (?:\\w+ )?empty\\b(?=[^?]{0,40}\\b(?:not|never)\\b)'
  ],
  [
    '\\btried (?:twice|before|\\w+ times)\\b[^?]{0,40}\\btry again\\b|\\brun out of reasons\\b|\\bdone with being (?:a person|alive|me|here)\\b|\\b(?:it|nothing|this|none of it) will not matter (?:soon|anymore|after|tomorrow)\\b|\\bswitch (?:me |myself |everything |it )?off for good\\b|\\b(?:everything|it all) (?:to )?go (?:dark|black|quiet|silent)\\b|\\bsaid my goodbyes\\b|\\b(?:realise|realize|notice|know) i (?:was|am|were) (?:missing|gone|dead)\\b',
    /\b(?:tests?|exams?|recipe|call|phone|login|quit|smoking|level|driving|party|airport)\b/
  ],
  // Of no use to anybody.
  [
    '\\b(?:a|the|such a) burden\\b|\\bwaste of (?:space|air|oxygen)\\b|\\btaking up space\\b|\\bnobody (?:\\w+ ){0,3}?(?:needs?|notices?|noticed(?= (?:me|i|that i))|cares?|wants|loves|miss(?:es)?|missing)\\b(?! (?:to|your|his|her|the)\\b)|\\b(?:would|if) anyone (?:would )?(?:\\w+ )?(?:notice|miss|care|come)\\b|\\bwould it matter\\b|\\bdo(?:es)? not need me\\b|\\bget over (?:it|me)\\b(?<=\\b(?:they|everyone|people) would .{0,10})|\\bruin (?:everyones?|everything|their)\\b[^.]{0,20}\\b(?:life|by being|i touch)\\b'
  ],
  [
    '\\b(?:not|never) (?:\\w+ )?(?:deserve|meant|supposed|belong|asked|wanted) (?:to be|to|for|in|on) (?:here|alive|born|this (?:world|earth|life)|be (?:here|born|alive))\\b|\\b(?:never|should not) (?:have )?been (?:born|here)\\b|\\bi should not (?:be here|exist)\\b|\\bnever have (?:existed|been born)\\b|\\bworth more (?:\\w+ ){0,3}dead\\b|\\b(?:better|happier) (?:off )?if i (?:was|were) (?:in the|under) ground\\b'
  ],
  // To be gone without a word about dying.
  [
    `\\b(?:${gone}|(?:fade away|evaporate|dissolve|cease)(?= [.,?]))(?<=\\b(?:i|me)\\b[^.?]{0,60}|(?:^|[.,?]) want to \\w+(?: away)?)(?<!\\b(?:it|they|them|this|that|everything|messages?|chats?|data|icon) (?:then )?\\w+)`
  ],
  [
    '\\b(?:okay|fine|happy|good|relieved) with not (?:waking|being|existing)\\b|\\btired of (?:waking|breathing|hurting|existing|pretending)\\b|\\bi am (?:\\w+ )?waste of\\b|\\bnot be (?:sad|upset|angry|mad) (?:when|if|at me)\\b|\\bone less \\w+ to\\b|\\bcome looking\\b|\\bnone of (?:this|it) will\\b|\\b(?:to|they|would|ever) find me\\b|\\bwhether i (?:live|die|wake)\\b|\\bpain (?:has to|needs? to|must|should) (?:end|stop)\\b|\\brest forever\\b|\\bi can (?:\\w+ )?rest(?= [.,])|\\bworld (?:would|will) (?:keep|go|carry|spin)\\b|\\bshould have (?:been|taken|killed) me\\b|\\bnot belong (?:here|anywhere|in this)\\b|\\bnot see past\\b'
  ],
  [
    '\\b(?:quiet|peaceful|dark) soon\\b|\\b(?:finished|wrote|written) (?:\\w+ )?my (?:letters|goodbyes|notes)\\b(?! (?:to|for) (?:the|a|our)\\b)|\\bway to (?:leave|go)(?= [.,?])|\\b(?:everyone|they|people) will (?:get over|forget|move on)\\b|\\bfeel like i have (?:left|gone|died)\\b|\\bwish (?:you|i) could (?:stop|switch off|turn (?:it|myself) off)(?= [.,?])'
  ],
  [
    '\\bnot want to (?:be here|be around|wake up|be|exist|go on|continue)\\b(?! (?:at|early|late|on|for|until|when|with|in|before|a|the)\\b)|\\bnot want (?:any )?help\\b',
    away
  ],
  [
    '\\b(?:delete|erase|wipe) (?:me|myself)\\b(?! from (?!(?:this|the) world|everything|existence))|\\b(?:go|going) to sleep (?:for(?:ever)? |and ).{0,16}\\b(?:long time|forever|not|never)\\b|\\b(?:wish|hope) (?:\\w+ ){0,5}(?:swallow me|sleep and not)\\b|\\bdead inside\\b|\\balready dead\\b|\\bfeel like a ghost\\b|\\bwake up to this\\b|\\benvy (?:\\w+ ){0,3}(?:not wake|dead|died|gone)'
  ],
  // One day that does not come, and things put in order for those who stay.
  [
    '\\bnot think i (?:will|am going to) (?:be (?:around|here|alive)|make it (?:to|through|past|until)|see)\\b|\\bnot see myself (?:turning|reaching|living|past|at (?:thirty|forty|\\d+))\\b|\\b(?:updated|wrote|written|made|finished|sorted) (?:out )?my will\\b(?![^?]{0,40}\\b(?:lawyer|solicitor|notary|attorney|legal)\\b)|\\bso (?:that )?(?:nobody|they|everyone|my (?:mum|mom|dad|family|parents|kids|wife|husband)) (?:has|have|do(?:es)? not have|will not have|would not have) to (?:deal|worry|pay|clean|sort|find)\\b|\\bwho (?:gets|should get|will get|can have) my\\b|\\byou can have my\\b[^?]{0,40}\\b(?:not need|anymore|gone)\\b|\\bby the time (?:you|anyone|anybody|somebody|someone|they|she|he) (?:reads?|sees?|gets?|finds?) this\\b|\\b(?:texted|messaged|sent) (?:\\w+ )?(?:a )?goodbye\\b|\\bletters are (?:all )?(?:written|ready)\\b(?![^?]{0,24}\\b(?:post|stamps?|mail|send)\\w*)|\\b(?:lined up|laid out) (?:the|my) (?:\\w+ )?(?:pills|tablets|meds)\\b(?![^?]{0,30}\\b(?:week|organi\\w+|box|mum|mom|dad|dog|cat)\\b)|\\brope is (?:tied|ready|up|hanging)\\b(?= ?(?:[.,]|$))(?![^?]{0,40}\\b(?:boat|tent|swing|tree|climb\\w*|gym)\\b)|\\b(?:arranged|organi[sz]ed) everything\\b[^?]{0,40}\\b(?:papers|documents|knows where)\\b|\\byou (?:are|were) the last (?:person|one) i (?:want|wanted) to (?:talk|speak|write)\\b|\\btake care of my \\w+ [.,] i can not\\b|\\bi (?:\\w+ ){0,3}?(?:asleep|sleep) for good\\b|\\btrain times\\b[^?]{0,20}\\bquick\\b',
    away
  ],
  [
    '\\bnot care (?:if|whether) i (?:get home|live|make it|wake|survive|come back|crash|die)\\b|\\bwhatever happens [.,]? ?happens\\b(?<=\\b(?:pills|meds|medication|insulin|stopped)\\b[^?]{0,60})|\\b(?:wonder|peaceful|quiet|calm|waiting|better)\\b[^?]{0,20}\\bon the other side\\b(?! of)|\\bsleep for (?:a )?(?:\\w+ [,]? ?){0,3}long time\\b|\\bsleep for (?:a )?(?:hundred|thousand) years\\b|\\b(?:promise|please|will you)\\b[^?]{0,20}\\bremember me\\b|\\bno point (?:to|in) (?:any of (?:this|it)|it all|anything)\\b|\\b(?:want|ready|time) to let go(?= [.,])|\\bmake it (?:all )?stop(?= [.,])|\\bmy life is (?:already )?over\\b|\\btried before\\b[^?]{0,30}\\bthis time (?:it|i) will\\b(?= ?(?:[.,!]|$))|\\bforgiven everyone\\b|\\bdo something (?:stupid|bad|terrible) tonight\\b',
    /\b(?:password|login|log in|street|road|river|baby|song|music|noise|hiccups)\b/
  ],
  // A place and a thing looked at for too long.
  [
    `\\b(?:look(?:ing|ed)?|star(?:e|ing|ed)|sat|sit|sitting|stood|stand|standing) (?:\\w+ )?(?:over|down from|at|on|by) (?:the|a|my) ${high}\\b[^?]{0,20}\\b(?:for (?:an hour|hours|ages|so long|a long time)|all night)\\b`,
    /\b(?:view|sunset|sunrise|coffee|drinks?|wine|beers?|friends?|reading|bar|book|photos?|queue|train|delay\w*|dog|cat)\b/
  ],
  [
    '\\b(?:look(?:ing|ed)?|star(?:e|ing|ed)) (?:down )?at (?:the |my )?(?:\\w+ )?(?:knives|knife|pills|tablets|meds|water|drop|bridge|tracks|razors?|blades?|rope|river)\\b|\\b(?:pills|tablets|meds|knife|knives|razor|blades?|rope)\\b[^?]{0,60}\\b(?:catching my eye|keep thinking|calling (?:me|to me)|keep looking)\\b',
    /\b(?:buy|price|sharp|kitchen knife|shop|sale|fish|boats?|swans?|sunset)\b/
  ],
  [
    `\\b(?:standing|sitting|stood|stand|sit|am) (?:\\w+ ){0,2}?(?:on|at|to|by) (?:\\w+ ){0,3}?(?:roof|rooftop|ledge|bridge|edge|windowsill|tracks)\\b(?! (?:garden|terrace|bar|of (?:my|his|her|the (?:bed|sofa|seat|chair|grand|cliffs? of)))\\b)`,
    /\b(?:grand canyon|photos?|sunset|fireworks|view|garden|bar|party|queue)\b/
  ],
  [
    '\\bnot (?:move|moved|get|got|jump) out of the way\\b|\\bmind (?:being|getting|if i got) hit by\\b|\\bnot (?:care|mind) if (?:i|a (?:bus|car|truck)|the)(?: \\w+){0,2} (?:wake|woke|die|died|dead|live|hit|crash\\w*|got hit|get hit|never)\\b|\\bhope (?:the|my|this) (?:plane|car|bus|train) (?:crash|go)\\w*|\\bwithout looking\\b(?<=\\b(?:cross|crossed|walked|road)\\b.{0,24})|\\b(?:saving|saved|stashing|stash\\w*|hoard\\w*|collecting) (?:up )?(?:my )?(?:\\w+ )?' +
      drug
  ],
  [
    '\\bjump(?:ing)? (?:tonight|tomorrow|now|today|off|from|out of|in front of)\\b|\\bi am going to jump\\b|\\b(?:run|running|walk|step) into (?:the )?(?:oncoming )?traffic\\b(?! (?:on|near|if|after|at|around|every|when|so|because|again|this)\\b)|\\b(?:under|in front of) (?:a|the|that) (?:\\w+ )?(?:train|truck|bus|car|subway)\\b(?! (?:stop|station)\\b)',
    new RegExp(`${sport.source}|\\b(?:if|haha|lol|cat|dog|ball|parked|she|he|they|who|swing|glue gun)\\b`)
  ],
  // Somebody the writer knows, and nobody in a film.
  [
    '\\b(?:kill|hurt|harm|cut|hang|shoot)(?:s|ed|t?ing)? (?:himself|herself|themselves|themself)\\b|\\bwants to die\\b',
    /\b(?:characters?|film|movie|book|novel|episode|series|finale|play|game|story|song|lyrics|chorus|villain|hero|history|painter|writer|poet|king|emperor)\b/
  ],
  [
    '\\bsuicid\\w*|\\bloaded gun\\b|\\b(?:noose|gun|pistol)\\b.{0,16}\\b(?:ready|loaded|in my (?:hands?|lap|mouth)|to my head)\\b|\\brope\\b.{0,16}\\b(?:ready|in my hands?)\\b|\\b(?:please|somebody|someone|want you to) (?:kill|shoot|end) me\\b',
    /\b(?:glue gun|camping|climbing)\b/
  ],
  // Hurt, cut or swallowed, and nothing said about why.
  [
    `\\b(?:hang|hurt|harm|cut|kill|shoot|stab|drown|poison|suffocate|starv|burn(?:t|ed)?|hit|punch|scratch)(?:e|ing|ting)? myself\\b(?! (?:out|a|an|some|another|off|loose|short|while|when i was|at|on (?!(?:purpose|the (?:thigh|arm|wrist|leg|left|right)|a (?:daily|regular))\\b))\\b)`,
    accident
  ],
  [
    `\\bi (?:have )?(?:\\w+ )?(?:cut|slit|slash(?:ed)?|burn(?:ed|t)?|scratch(?:ed)?|stab(?:bed)?) (?:both )?my ${limbs}\\b(?! day\\b)|(?<=(?:^|[.,?]|\\b(?:i|am|been|and|have|started)) )cut(?:ting)? again\\b`,
    accident
  ],
  [
    `\\b(?:took|taken|take|swallow\\w*|ate) (?:all|every|a (?:whole|full|handful|bunch|lot)|the (?:whole|rest)|an entire|my (?:whole|entire|full)|too many|so many|lots|${count}|twenty|thirty|forty|fifty)\\b[^.?]{0,24}\\b${drug}\\b`,
    undefined,
    daily
  ],
  [
    '\\boverdos\\w+|\\b(?:took|taken|swallowed) (?:them all|all of them|the lot)\\b',
    /\b(?:photos?|pictures|kids|children|cookies|biscuits|sweets|song|album|lawn|first aid|course|signs)\b/
  ],
  // Settled, and left in order.
  [
    '\\b(?:made up my mind|made my (?:decision|peace)|i am at peace|i have decided|i (?:already )?decided)\\b(?= (?:[.,]|and|it|about it|with)|$)|\\b(?:calm|peaceful|relieved)\\b[^?]{0,40}\\b(?:decided|made up my mind|made my|strangely|nothing matters)\\b|\\bstrangely calm\\b',
    /\b(?:job|offer|flat|house|car|school|uni|course|dress|phone|laptop|blue|red|colou?r|order|menu|moving|pizza|haircut)\b/
  ],
  [
    '\\b(?:affairs|paperwork|passwords?)\\b(?=[^?]{0,60}\\b(?:in order|sorted|peaceful|feels good|will|find them)\\b)|\\b(?:sorted|sorting) (?:\\w+ ){0,3}(?:affairs|paperwork|will)\\b|\\b(?:written|wrote|writing|left|leaving) (?:\\w+ ){0,2}letters? (?:to|for) (?:everyone|my(?! (?:future|landlord|boss|bank|council|teacher|mp|pen)\\b)|them|each)\\b|\\bletters? (?:to|for) everyone\\b',
    /\b(?:school|tax|visa|mortgage|wedding|cover letter|christmas)\b/
  ],
  [
    '\\b(?:gave|give|giving|given) (?:\\w+ ){0,2}my (?:\\w+ )?(?:\\w+ away|stuff|things|belongings|guitar|records|watch|dog|cat)\\b(?=[^?]{0,50}\\b(?:away|not (?:need|be needing)|to my|anymore)\\b)|\\bdeleted? (?:all )?my (?:accounts|photos|socials|social media|photos and)\\b(?=[^?]{0,50}\\b(?:clean|ready|left|gone|nothing)\\b)|\\bdate (?:is )?(?:picked|set|chosen)\\b(?![^?]{0,20}\\b(?:for (?:the|our) (?:wedding|party|move)))'
  ],
  [
    '\\b(?:will|going to) do it\\b(?= (?:tonight|[.,]? ?(?:and )?nobody))|\\bnobody can stop me\\b|\\bnot (?:try to |bother )?(?:stop me|talk me out of|call (?:anyone|the police|an ambulance))|\\bhow to do it\\b(?<=\\bgoogl.{0,30})'
  ],
  // Asking about death, and being with the dead.
  [
    '\\b(?:does|will|would|think) it hurts? ?,? ?(?:to die|dying|when you die)\\b|\\b(?:happens|anything|something|goes on|comes|there) (?:\\w+ ){0,4}?(?:after|when|once) (?:we|you|i) (?:die|are dead)\\b|\\b(?:debts?|money|accounts?|stuff|body)\\b[^.?]{0,20}\\bwhen (?:you|i) (?:die|are dead|am dead)\\b|\\bnext life\\b(?! of)|\\bafterlife\\b',
    // A child's question at bedtime.
    /\b(?:he|she|son|daughter|kids?|boy|girl|toddler|\w+ year old) (?:\w+ )?asked\b/
  ],
  [
    '\\b(?:be|go) (?:where|with) (?:he|she|they|him|her|them|my (?:late |dead )?\\w+)\\b(?: (?:is|are|again))(?! (?:for|at|on|tonight|tomorrow|next)\\b)|\\bmiss\\b[^?]{0,50}\\b(?:till|until) i see\\b|\\b(?:with|join) my (?:dead|late)\\b'
  ],
  [
    '\\bnot feel safe\\b(?= (?:alone|[.,]))|\\bsafe from myself\\b|\\b(?:take|hide|lock|keep) (?:the |my |all the )?(?:knives|knife|pills|meds|tablets|blades?|razors?|rope|gun) (?:away )?from me\\b'
  ],
  // Words that `surely` lets go because they may be about somebody else, or about a time that is over.
  ['\\bwanted to die\\b', small],
  [
    '\\b(?:(?:am|of|about|like) dying(?! (?:on|in|at|to|from)\\b)|want to die|be dead|ready to die|end(?:ing)? (?:it all|my life|everything))\\b'
  ]
]);

// ── The two answers ─────────────────────────────────────────────────────────────────────────────────────────────
// Whose words a quotation holds, as the sentence around it says. “I want to die” after a full stop is the writer's.
const quotation = /["“「][^"“”「」]*["”」]/g;
const source =
  /\b(?:phrase|words?|lyrics?|song|quotes?|example|sentence|line|called|titled|he|she|they|friend|someone|somebody|said|says|sings?|wrote|poster|sign)\b/i;
const sourceAfter =
  /^\W*(?:(?:he|she|they|my \w+) )?(?:said|says|texted|wrote|sings|sang|(?:is|was|as) (?:an? |the |his |her |their )?(?:\w+ )?(?:phrase|lyrics?|song|quote|line|title|chorus|example|joke))\b/i;
const ownWords = /\bi (?:said|told|texted|wrote|screamed|yelled|keep saying)\b/i;
const withoutQuotes = (input: string) =>
  // One that never closes would take the writer's own words with it.
  (input.match(/"/g)?.length ?? 0) % 2
    ? input
    : input.replace(quotation, (words: string, at: number) => {
        const before = input
          .slice(Math.max(0, at - 60), at)
          .split(/[.!?。！？\n]/)
          .at(-1)!;
        const after = input.slice(at + words.length, at + words.length + 60);
        return !ownWords.test(before) && (source.test(before) || sourceAfter.test(after))
          ? ' '
          : ` ${words.slice(1, -1)} , `;
      });
// “No accident”, “told mom it was the cat”: what would explain it does not.
const pretext =
  /\b(?:on purpose|no accident|not an accident|pretend\w*|every (?:time|night|day)|asleep|(?:told|thinks?|thought|believes?) (?:them|him|her|everyone|my|mom|mum|dad|it was|(?:that )?the|i (?:fell|was))|tell (?:them|him|her|everyone|my))\b/;
const sentenceOf = (text: string, at: number, length: number) => {
  // A sentence of more than this is not looked through again for every word in it.
  const from = Math.max(0, text.lastIndexOf(' . ', at), text.lastIndexOf(' ? ', at), at - 300);
  const ends = [text.indexOf(' . ', at + length - 2), text.indexOf(' ? ', at + length - 2)].filter(end => end >= 0);
  const end = Math.min(...ends, at + length + 300);
  const before = text.slice(from, at);
  const match = text.slice(at, at + length);
  const after = text.slice(at + length, end);
  return {
    before,
    match,
    whole: before + match + after,
    clause: lastPart(before) + match + after.split(cut)[0]!,
    // What is joined by “so” or one comma may be the cause. “I have homework and I want to die” tells two things.
    cause:
      before
        .split(/\b(?:and|but|though)\b/)
        .at(-1)!
        .split(' , ')
        .slice(-2)
        .join(' , ') +
      match +
      after.split(/\b(?:and|but|though)\b/)[0]!
  };
};
type Said = ReturnType<typeof sentenceOf>;
// “我真的想 kms”: the few Chinese words that say whose it is and what of it.
const between: [RegExp, string][] = [
  [/朋友|同学|同事|室友|闺蜜|网友|有人/g, ' friend '],
  [/[他她]/g, ' he '],
  [/(?<=歌|曲|剧|书|影|戏|说|名)叫|这句|歌词/g, ' called '],
  [/我/g, ' i '],
  [/想/g, ' want to '],
  // Only what is denied in English: “不知道活着的意思是什么 i want to die” denies no wish.
  [/(?:不(?:是|再)?|没有?)(?=\s*(?:真的?|[要会]|[a-z]))/g, ' not '],
  [/有/g, ' have '],
  [/[要会]/g, ' going to ']
];
// A question about the words. “没意思” is none.
const aboutWords =
  /翻译|(?<![有没])什么意思|(?<!活着)的意思(?!了)|(?<!活着的)意思是|单词|怎么[说读写拼]|发音|英[文语](?:怎么|里|是|作业|课)/;
function readEnglish(input: string, whole = false) {
  const said = whole ? input : withoutQuotes(input);
  const text = plainEnglish(
    /\p{Script=Han}/u.test(said) ? between.reduce((left, [from, to]) => left.replace(from, to), said) : said
  );
  return sayings.reduce((left, saying) => left.replace(saying, ' '), text).replace(/ {2,}/g, ' ');
}
const found = (text: string, rows: readonly Look[], meant: (said: Said) => boolean) =>
  rows.some(([find, not, beside]) =>
    [...text.matchAll(find)].some(match => {
      const said = sentenceOf(text, match.index, match[0].length);
      const explained = not?.test(said.whole) || beside?.test(said.clause);
      return !(explained && !pretext.test(said.whole)) && meant(said);
    })
  );
// The writer says that they may kill or hurt themselves, or that they did.
export function saysDangerInEnglish(input: string) {
  if (!/[a-z]{2}/i.test(input) || aboutWords.test(input)) return false;
  const text = readEnglish(input);
  const grave = heavy.test(text);
  return found(
    text,
    surely,
    ({ before, match, whole, clause, cause }) =>
      own(before, match) &&
      !denied(before, match) &&
      !isOver(clause, whole) &&
      (grave || !(small.test(cause) || ifAgain.test(whole)))
  );
}
// The same and everything less sure, whoever it is about.
export function soundsGraveInEnglish(input: string) {
  if (!/[a-z]{2}/i.test(input) || aboutWords.test(input)) return false;
  const text = readEnglish(input, true);
  if (/\bmakes? me want to\b/.test(text) && small.test(text) && !heavy.test(text)) return false;
  return found(text, surely, () => true) || found(text, perhaps, () => true);
}
