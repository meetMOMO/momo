import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  faultNotice,
  helpLine,
  messages,
  otherSupport,
  support,
  type ReplyLanguage,
  type SupportLine
} from '@meetmomo/momo-core';
import type { Replied, Notice } from './call.js';
import { frames, wholeFile } from './sound.js';

// The fixed sentences a device has to say even if reading aloud is off, its service is down or its day is used up
// (MOMO-US-623). They are recorded beforehand and kept on our own disk, so nobody outside learns that one was needed.
// A file is named after the words it holds. Words that change have no recording until someone makes a new one.
export type NoticeId =
  | 'crisis'
  | 'other'
  | 'fault'
  | 'faultBlocked'
  | 'faultBudget'
  | 'safe'
  | 'budget'
  | 'unavailable'
  | 'offline'
  | 'changed'
  | 'externalOffline'
  | 'agree'
  | 'intro'
  | 'rest'
  | 'done'
  | 'failed'
  | 'unsupported';
export type NoticeText = { id: NoticeId; language: ReplyLanguage; text: string; spoken: string; file: string };

const own: Record<ReplyLanguage, Record<'intro' | 'rest' | 'done' | 'failed' | 'unsupported', string>> = {
  'zh-CN': {
    intro: '先告诉你一声：我是 AI，不是真人，这里没有人工值守。你说的话会转成文字，存进你的聊天记录。',
    rest: '我们已经聊了很久了，休息一下吧：站起来走走、喝点水，也可以和身边的人聊聊。想继续也可以。',
    done: '好了。',
    failed: '这次没调成，你可以按设备上的按键。',
    unsupported: '这件事我在这台设备上做不了。'
  },
  en: {
    intro:
      'Before we start: I’m an AI, not a person, and nobody is monitoring this. What you say is turned into text and kept in your chat history.',
    rest: 'We’ve been talking for a long time. Time for a break: stand up, have some water, maybe talk with someone near you. We can go on if you like.',
    done: 'Done.',
    failed: 'That didn’t work this time. You can use the buttons on the device.',
    unsupported: 'I can’t do that on this device.'
  }
};
// Nothing said before they agree is stored or answered (MOMO-US-503). It may have been a call for help, so where to turn
// comes along, as with everything else that stops the answers.
const agree: Record<ReplyLanguage, string> = {
  'zh-CN': '说明更新了，刚才那句话没有存下来。请先在手机或网页上看过新的说明并同意，再接着聊。',
  en: 'The notice has changed, and what you just said was not kept. Please read the new one and agree to it on your phone or the page before we go on. '
};
// On a server somebody does handle a crisis, and may read along while Momo is debugged. This much is always true.
const hostedIntro: Record<ReplyLanguage, string> = {
  'zh-CN': '先告诉你一声：我是 AI，不是真人，这里不是实时人工服务。你说的话会转成文字，存进你的聊天记录。',
  en: 'Before we start: I’m an AI, not a person, and this is not a live human service. What you say is turned into text and kept in your chat history.'
};
// Heard once, a number is easily missed. It is read twice, digit by digit.
function twice(text: string, language: ReplyLanguage, phone?: string) {
  if (!phone || !text.includes(phone)) return text;
  const digits = phone.replace(/\D/g, '').split('').join(' ');
  return language === 'en' ? `${text} Once more, the number is ${digits}.` : `${text}我再说一遍，电话是 ${digits}。`;
}

export function noticeTexts(region: string, line?: SupportLine, hosted = true): NoticeText[] {
  const phone = line?.region === region ? line.phone : region === 'US' ? '988' : undefined;
  return (['zh-CN', 'en'] as const).flatMap(language => {
    const texts: Partial<Record<NoticeId, string>> = {
      crisis: support(region, language, line),
      other: otherSupport(region, language, line),
      fault: faultNotice(region, language, undefined, line),
      faultBlocked: faultNotice(region, language, undefined, line, 'blocked'),
      faultBudget: faultNotice(region, language, undefined, line, 'budget'),
      safe: messages[language].safe,
      budget: messages[language].budget,
      unavailable: messages[language].unavailable,
      agree: agree[language] + helpLine(region, language, line),
      // Only a developer's machine answers with these.
      ...(hosted
        ? {}
        : {
            offline: messages[language].offline,
            changed: messages[language].changed,
            externalOffline: messages[language].externalOffline
          }),
      ...own[language],
      ...(hosted ? { intro: hostedIntro[language] } : {})
    };
    return Object.entries(texts).map(([id, text]) => {
      const spoken = twice(text, language, phone);
      const digest = createHash('sha256').update(`${language}\n${spoken}`).digest('hex').slice(0, 32);
      return { id: id as NoticeId, language, text, spoken, file: `${digest}.wav` };
    });
  });
}

// A recording has to be there, be sound we can play, and not be silent.
async function audible(audio: Uint8Array) {
  try {
    let loud = false;
    let count = 0;
    for await (const frame of frames(wholeFile(audio))) {
      count++;
      loud ||= frame.some(sample => Math.abs(sample) > 500);
    }
    return loud && count > 2;
  } catch {
    return false;
  }
}

export function noticeShelf(texts: NoticeText[], folder?: string) {
  const load = async ({ file }: NoticeText) =>
    folder ? readFile(join(folder, file)).catch(() => undefined) : undefined;
  const notice = async (entry?: NoticeText): Promise<Notice | undefined> =>
    entry && { text: entry.text, audio: await load(entry) };
  return {
    async missing() {
      const missing: NoticeText[] = [];
      // One after another: this only happens when the service starts.
      for (const entry of texts) {
        const audio = await load(entry);
        if (!audio || !(await audible(audio))) missing.push(entry);
      }
      return missing;
    },
    say: (id: NoticeId, language: ReplyLanguage) =>
      notice(texts.find(entry => entry.id === id && entry.language === language)),
    // A developer's reply names its cause at the end, so the beginning decides.
    async forReply({ text, kind }: Pick<Replied, 'text' | 'kind'>) {
      const entry =
        texts.find(other => text === other.text) ??
        texts.find(other => text.startsWith(other.text)) ??
        // The words shown may belong to another region. The general advice is better than silence.
        texts.find(other => other.id === kind && other.language === (/\p{Script=Han}/u.test(text) ? 'zh-CN' : 'en'));
      const found = await notice(entry);
      return found && { ...found, text };
    }
  };
}
export type NoticeShelf = ReturnType<typeof noticeShelf>;
