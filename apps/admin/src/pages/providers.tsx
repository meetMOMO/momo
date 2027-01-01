import { useState } from 'react';
import { api, useLoad, useStep } from '../api';
import { named, refusals, when } from '../copy';
import type { Provider, ProviderSettings, Region, Setup, Way } from '../types';
import { Ask, Loaded, notify, Page, Reason, reasonIn, Table, Tag } from '../ui';

// MOMO-US-414, 511, 512. The database decides what is allowed. This page only says why not.
const ways: Record<Way, string> = { reply: '生成回复', speech: '朗读', hearing: '语音识别' };
const adapters: Record<Provider['adapter'], { name: string; steps: Way[]; hint: string }> = {
  chat: { name: 'OpenAI 兼容接口', steps: ['reply', 'hearing'], hint: '写到 /v1 为止，不带 /chat/completions' },
  minimax: { name: 'MiniMax 朗读', steps: ['speech'], hint: '写到 /v1 为止，例如 https://api.minimax.cn/v1' },
  bailian: { name: '百炼朗读', steps: ['speech'], hint: '例如 https://dashscope.aliyuncs.com/api/v1' }
};
const facts: Record<string, string> = {
  company: '公司',
  stored_in: '数据存在哪',
  computed_in: '在哪处理',
  retention: '保留多久',
  training: '是否用于训练',
  source: '依据的网址',
  checked: '核对日期',
  key: '密钥'
};
const checkCodes: Record<string, string> = {
  timeout: '30 秒没有答复',
  answer: '对方答复了，但内容不对',
  key: '密钥解不开。服务器可能换过 MOMO_PROVIDER_KEY，请重新填密钥',
  network: '连不上',
  INSIDE_ADDRESS: '这个域名指向内网地址，所以没有发出去',
  ENOTFOUND: '找不到这个域名',
  ECONNREFUSED: '对方拒绝连接'
};
const statuses: Record<number, string> = {
  400: '对方不认这个请求，多半是模型名或音色不对',
  401: '密钥不对',
  402: '余额不足',
  403: '密钥没有权限',
  404: '地址或模型名不对',
  429: '对方限流，或者额度用完'
};

// Changing who answers may take the database 20 seconds, and after that the group is told, which may take 10 more.
const switchMs = 45_000;
// A guess to start with. The laws and the offers changed faster than that in 2026.
const recheckAfterMs = 180 * 86_400_000;
const names = new Intl.DisplayNames('zh-CN', { type: 'region' });
const country = (code: string) => {
  try {
    return names.of(code) ?? code;
  } catch {
    return code;
  }
};
const countries = (codes: string[] = []) => codes.map(country).join('、') || '—';
const read = (form: FormData, name: string) => String(form.get(name) ?? '').trim();
const codesIn = (form: FormData, name: string) => [
  ...new Set(
    read(form, name)
      .toUpperCase()
      .split(/[\s,，、]+/)
      .filter(Boolean)
  )
];

function checked({ check }: Provider) {
  if (!check) return <Tag>没试过</Tag>;
  if (!check.finished_at)
    return Date.now() - Date.parse(check.asked_at) < 60_000 ? (
      <span role="status">正在试…</span>
    ) : (
      <Tag tone="warn">没有结果，可能已经扣费</Tag>
    );
  const { ok, ms, status, code } = check.result ?? { ok: false };
  const why = refusals[String(code)] ?? checkCodes[String(code)] ?? (status && statuses[status]);
  return (
    <>
      <Tag tone={ok ? (check.current ? 'good' : undefined) : 'bad'}>
        {ok ? (check.current ? '能用' : '上次能用，之后改过') : '没成功'}
      </Tag>
      <small>
        {when(check.finished_at)}
        {ok && ms !== undefined && `，${(ms / 1000).toFixed(1)} 秒`}
      </small>
      {!ok && (
        <small>
          {why ?? '对方没有给出能用的答复'}
          {(status || code) && `（${[status, code].filter(Boolean).join(' · ')}）`}
        </small>
      )}
    </>
  );
}

type Asking =
  | { kind: 'region'; region?: Region }
  | { kind: 'open'; region: Region }
  | { kind: 'route'; region: Region; step: Way }
  | { kind: 'back'; region: Region; step: Way; previous: string[] | null }
  | { kind: 'edit'; provider?: Provider }
  | { kind: 'enable' | 'disable' | 'remove'; provider: Provider };

function Countries({ name, label, value, hint }: { name: string; label: string; value?: string[]; hint: string }) {
  return (
    <label>
      {label}
      <input name={name} defaultValue={value?.join(' ')} autoComplete="off" autoCapitalize="characters" />
      <small>{hint}</small>
    </label>
  );
}

function EditRegion({ region, close }: { region?: Region; close: () => void }) {
  return (
    <Ask
      title={region ? `改区域：${region.name}` : '新增区域'}
      says="这里写的是这个区域的用户说的话，可以由哪些国家的公司保存和处理。填之前先请懂当地法律的人确认。"
      confirm="保存"
      said="区域已保存。"
      close={close}
      errors={refusals}
      run={form =>
        api('/regions', {
          code: region?.code ?? read(form, 'code').toUpperCase(),
          name: read(form, 'name'),
          stored_in: codesIn(form, 'stored_in'),
          computed_in: codesIn(form, 'computed_in'),
          phone: read(form, 'phone') || undefined,
          phone_source: read(form, 'phone_source') || undefined,
          phone_checked: read(form, 'phone_checked') || undefined,
          reason: reasonIn(form)
        })
      }
    >
      {!region && (
        <label>
          代码
          <input name="code" required pattern="[A-Za-z]{2}" maxLength={2} autoComplete="off" />
          <small>两个字母，例如 CN。定了不能改</small>
        </label>
      )}
      <label>
        名称
        <input name="name" required maxLength={40} defaultValue={region?.name} autoComplete="off" />
      </label>
      <Countries name="stored_in" label="数据可以存在" value={region?.stored_in} hint="国家代码，用空格隔开，例如 CN" />
      <Countries name="computed_in" label="可以在哪里处理" value={region?.computed_in} hint="同上" />
      <label>
        求助电话
        <input name="phone" defaultValue={region?.phone ?? ''} maxLength={24} autoComplete="off" />
        <small>用户说到危险时给他看的号码。没填的话，只给一般的求助建议</small>
      </label>
      <label>
        电话是从哪里查到的
        <input name="phone_source" defaultValue={region?.phone_source ?? ''} maxLength={200} autoComplete="off" />
      </label>
      <label>
        哪天核对过
        <input name="phone_checked" type="date" defaultValue={region?.phone_checked ?? ''} />
      </label>
      <Reason />
    </Ask>
  );
}

function EditProvider({ provider, lock, close }: { provider?: Provider; lock: boolean; close: () => void }) {
  const [step, setStep] = useState<Way>(provider?.step ?? 'reply');
  const fitting = (Object.keys(adapters) as Provider['adapter'][]).filter(name => adapters[name].steps.includes(step));
  const [picked, setPicked] = useState<Provider['adapter']>(provider?.adapter ?? 'chat');
  const adapter = fitting.includes(picked) ? picked : fitting[0]!;
  const old: Partial<ProviderSettings> = provider?.draft ?? provider?.live ?? {};
  const text = (name: keyof ProviderSettings, label: string, hint?: string, required = false) => (
    <label>
      {label}
      <input name={name} required={required} defaultValue={String(old[name] ?? '')} autoComplete="off" />
      {hint && <small>{hint}</small>}
    </label>
  );
  return (
    <Ask
      title={provider ? `改供应商：${provider.name}` : '新增供应商'}
      says={
        provider?.live
          ? '改完先存成草稿，现在用的那份不变。试成功、点了启用，才会换过去。'
          : '先存成草稿，不会马上用。试成功、点了启用，再到区域里选它。'
      }
      confirm="存成草稿"
      said="草稿已保存。"
      close={close}
      errors={refusals}
      run={form =>
        api('/providers', {
          id: provider?.id,
          name: read(form, 'name'),
          step,
          adapter,
          key: read(form, 'key') || undefined,
          settings: {
            base_url: read(form, 'base_url'),
            ...(adapter === 'bailian' ? {} : { model: read(form, 'model') }),
            ...(adapter === 'minimax' ? { voices: [read(form, 'voice_1'), read(form, 'voice_2')] } : {}),
            ...(step === 'speech' ? { daily: Number(read(form, 'daily')) } : {}),
            stored_in: codesIn(form, 'stored_in'),
            computed_in: codesIn(form, 'computed_in'),
            ...Object.fromEntries(
              ['company', 'retention', 'training', 'source', 'checked'].flatMap(name =>
                read(form, name) ? [[name, read(form, name)]] : []
              )
            )
          },
          reason: reasonIn(form)
        })
      }
    >
      <label>
        名称
        <input name="name" required maxLength={40} defaultValue={provider?.name} autoComplete="off" />
        <small>只有后台和值班群看得到，例如「百炼 国际版」</small>
      </label>
      {!provider && (
        <>
          <label>
            做哪一步
            <select value={step} onChange={event => setStep(event.target.value as Way)}>
              {Object.entries(ways).map(([way, name]) => (
                <option key={way} value={way}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label>
            哪种接口
            <select value={adapter} onChange={event => setPicked(event.target.value as Provider['adapter'])}>
              {fitting.map(name => (
                <option key={name} value={name}>
                  {adapters[name].name}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      {text('base_url', '地址', adapters[adapter].hint, true)}
      <label>
        密钥
        <input name="key" type="password" disabled={!lock} maxLength={512} autoComplete="off" />
        <small>
          {!lock
            ? '服务器还没填 MOMO_PROVIDER_KEY，现在不能填'
            : old.key_tail
              ? `已有一个，尾号 ${old.key_tail}。留空就不变`
              : '加密保存。以后在后台只看得到最后四位'}
        </small>
      </label>
      {adapter !== 'bailian' && text('model', '模型名', undefined, true)}
      {adapter === 'minimax' &&
        ['voice_1', 'voice_2'].map((name, index) => (
          <label key={name}>
            音色编号 {index + 1}
            <input name={name} required defaultValue={old.voices?.[index] ?? ''} maxLength={128} autoComplete="off" />
          </label>
        ))}
      {step === 'speech' && (
        <label>
          每天最多读多少字符
          <input name="daily" type="number" required min={1} max={1e9} defaultValue={old.daily} />
          <small>所有用户加起来，用完就不朗读，防止费用失控</small>
        </label>
      )}
      <h3>核对过的事实</h3>
      <p className="intro">启用前要填全。以合同和对方的官方说明为准，查不到就先别启用。</p>
      {text('company', '公司', '合同上的全名')}
      <Countries name="stored_in" label="数据存在" value={old.stored_in} hint="国家代码，用空格隔开，例如 CN SG" />
      <Countries
        name="computed_in"
        label="在哪里处理"
        value={old.computed_in}
        hint="会跨国调度的，把可能的国家都写上"
      />
      {text('retention', '保留多久', '例如「不保留」「30 天」')}
      {text('training', '会不会拿去训练', '例如「不会」')}
      {text('source', '依据的网址', '以 https:// 开头')}
      <label>
        哪天核对的
        <input name="checked" type="date" defaultValue={old.checked ?? ''} />
      </label>
      <Reason />
    </Ask>
  );
}

// The switch holds either way. Without the notice somebody has to tell the others (MOMO-US-512).
const switched = (said: string, close: () => void) => (result?: { told: boolean }) => {
  if (result?.told === false) notify.failed(`${said}通知没有送到值班群，请自己告诉值班的人。`);
  else notify.done(said);
  close();
};

function Choose({ region, step, setup, close }: { region: Region; step: Way; setup: Setup; close: () => void }) {
  const now = region.routes[step]?.providers ?? null;
  const live = setup.providers.filter(provider => provider.step === step && provider.live);
  const own = region.code === setup.server.region;
  const select = (name: string, label: string, value: string | undefined, none?: string) => (
    <label>
      {label}
      <select name={name} defaultValue={value ?? ''} required={none === undefined}>
        {(none !== undefined || !value) && <option value="">{none ?? '请选择'}</option>}
        {name === 'first' && own && <option value="env">服务器 .env 里的</option>}
        {live.map(({ id, name, live }) => (
          <option key={id} value={id}>
            {name} · {countries(live!.stored_in)}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <Ask
      title={`${region.name}：${ways[step]}用哪家`}
      says={
        <>
          <p>
            {step === 'reply'
              ? '保存以后，这个区域的下一条消息就用新的这家。已经在等回复的消息，还由原来那家答完。以前的聊天不会发给新的这家。'
              : '保存以后马上换过去。换了公司，用户要重新同意才会接着用。'}
          </p>
          {!live.length && <p className="alert">还没有启用的{ways[step]}供应商。先在下面新增、试一句、启用。</p>}
        </>
      }
      confirm="换成这个"
      done={switched('已经换好，从下一条消息开始用。', close)}
      close={close}
      errors={refusals}
      run={form =>
        api<{ told: boolean } | undefined>(
          `/regions/${region.code}/${step}`,
          {
            providers:
              read(form, 'first') === 'env' ? null : ['first', 'second'].map(name => read(form, name)).filter(Boolean),
            shown: now,
            reason: reasonIn(form)
          },
          switchMs
        )
      }
    >
      {select(
        'first',
        step === 'speech' ? '默认用' : '选哪家',
        now ? now[0] : own ? 'env' : undefined,
        step === 'reply' ? undefined : `不用，关掉${ways[step]}`
      )}
      {step === 'speech' && select('second', '另外还能选', now?.[1], '没有')}
      <Reason />
    </Ask>
  );
}

const steps = {
  enable: {
    title: '启用 ',
    says: '草稿会变成正式的设置。已经在用它的区域，从下一条消息开始用新设置。',
    confirm: '启用',
    said: '已启用。'
  },
  disable: {
    title: '停用 ',
    says: '从下一条消息起不再给它发任何内容，已经发出去的收不回来。用它的区域会没有这一步：没有回复供应商的区域，用户只会收到暂时不能回复的说明，求助照常。停用朗读的那家，用它的用户朗读会关掉。再启用也不会接着读，要用户自己重新打开，打开就是同意，音色还是原来的。',
    confirm: '停用',
    said: '已停用。'
  },
  remove: {
    title: '删除 ',
    says: '设置和密钥都会删掉，不能恢复。操作记录会留着。',
    confirm: '删除',
    said: '已删除。'
  }
};

// The conclusion of MOMO-US-409 is a file on the server. Nobody can fill it in here.
const notEvaluated = <Tag tone="warn">没有评测过</Tag>;

export function Providers() {
  // While a try is running the answer comes in a few seconds.
  const setup = useLoad<Setup>('/providers', data =>
    data?.providers.some(({ check }) => check && !check.finished_at && Date.now() - Date.parse(check.asked_at) < 60_000)
      ? 1500
      : false
  );
  const [asking, setAsking] = useState<Asking>();
  const close = () => setAsking(undefined);
  const called = (ids?: string[] | null) =>
    ids?.map(id => setup.data?.providers.find(provider => provider.id === id)?.name ?? '已删除').join('、');
  const attempt = useStep(async (provider: Provider) => {
    try {
      await api(`/providers/${provider.id}/check`, {});
    } catch (error) {
      const code = (error as { code?: string }).code ?? '';
      notify.failed(refusals[code] ?? '没能开始试，请刷新再看。');
      throw error;
    }
  });
  return (
    <Page
      title="区域和供应商"
      intro="每个区域用哪家的模型写回复、朗读和听录音，在这里定。检查安全的模型是我们自己的，所有区域共用，不在这里改。"
    >
      <Loaded from={setup}>
        {data => {
          const { server, regions, providers } = data;
          const usedIn = (id: string) =>
            regions.filter(({ routes }) => Object.values(routes).some(route => route.providers.includes(id)));
          function current(region: Region, step: Way) {
            const route = region.routes[step];
            if (route) {
              const live = route.providers.map(id => providers.find(provider => provider.id === id)?.live);
              const untested =
                step === 'reply' && live.some(found => found && !region.evaluated.includes(found.model!));
              return (
                <>
                  {called(route.providers) || '关掉了'} {live.some(found => !found) && <Tag tone="bad">已停用</Tag>}
                  {untested && notEvaluated}
                </>
              );
            }
            if (region.code !== server.region) return <Tag tone="warn">还没选</Tag>;
            const own = (
              step === 'reply'
                ? [server.steps.reply]
                : step === 'hearing'
                  ? [server.steps.transcription]
                  : [server.steps.speech_minimax, server.steps.speech_aliyun]
            ).filter(found => !!found);
            return (
              <>
                {own.map(found => [found.model, found.address].filter(Boolean).join(' · ')).join('、') || '没有打开'}
                <small>来自服务器的 .env</small>
                {step === 'reply' && !region.evaluated.includes(server.steps.reply?.model ?? '') && notEvaluated}
              </>
            );
          }
          return (
            <>
              <section className="card">
                <h2>服务器</h2>
                <p>
                  {server.country
                    ? `服务器在${country(server.country)}。所有区域的账号和聊天都存在这台服务器上，所以只能开放允许数据存在${country(server.country)}的区域。`
                    : '还不知道服务器在哪个国家。请在服务器的 .env 里填 MOMO_SERVER_COUNTRY，再重新部署。填了才能开放区域。'}
                </p>
                {!server.lock && (
                  <p className="alert">
                    还不能保存密钥。请在服务器上运行 ./momo.sh secrets 生成 MOMO_PROVIDER_KEY，再重新部署。
                  </p>
                )}
              </section>
              <h2>区域</h2>
              <button type="button" className="primary" onClick={() => setAsking({ kind: 'region' })}>
                新增区域
              </button>
              {!regions.length && (
                <p className="empty">还没有设过区域。现在所有用户都用服务器 .env 里的那一套，照常工作。</p>
              )}
              {regions.map(region => (
                <section key={region.code} className="card" aria-label={region.name}>
                  <header>
                    <h2>
                      {region.name}（{region.code}）
                    </h2>
                    <Tag tone={region.opened ? 'good' : undefined}>{region.opened ? '已开放注册' : '没开放注册'}</Tag>
                    {region.code === server.region && <Tag>服务器自己的区域</Tag>}
                    {region.people && <Tag>有真实用户</Tag>}
                  </header>
                  <dl>
                    <dt>数据可以存在</dt>
                    <dd>{countries(region.stored_in)}</dd>
                    <dt>可以在哪里处理</dt>
                    <dd>{countries(region.computed_in)}</dd>
                    <dt>求助电话</dt>
                    <dd>{region.phone ? `${region.phone}，${region.phone_checked} 核对过` : '没有登记'}</dd>
                  </dl>
                  <Table head={['步骤', '现在用', '']} empty="" stack>
                    {(Object.keys(ways) as Way[]).map(step => {
                      const route = region.routes[step];
                      const previous = route?.previous ?? null;
                      return (
                        <tr key={step}>
                          <td>{ways[step]}</td>
                          <td className="text">{current(region, step)}</td>
                          <td className="steps">
                            <button
                              type="button"
                              aria-label={`换${region.name}的${ways[step]}`}
                              onClick={() => setAsking({ kind: 'route', region, step })}
                            >
                              换
                            </button>
                            {route && (previous || region.code === server.region) && (
                              <button
                                type="button"
                                aria-label={`退回${region.name}的${ways[step]}`}
                                onClick={() => setAsking({ kind: 'back', region, step, previous })}
                              >
                                退回上一个
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </Table>
                  <div className="buttons">
                    <button type="button" onClick={() => setAsking({ kind: 'region', region })}>
                      改区域
                    </button>
                    <button type="button" onClick={() => setAsking({ kind: 'open', region })}>
                      {region.opened ? '停止开放' : '开放注册'}
                    </button>
                  </div>
                </section>
              ))}
              <h2>供应商</h2>
              <button type="button" className="primary" onClick={() => setAsking({ kind: 'edit' })}>
                新增供应商
              </button>
              {!providers.length && <p className="empty">还没有在后台加过供应商。</p>}
              {providers.map(provider => {
                const settings = (provider.draft ?? provider.live)!;
                const used = usedIn(provider.id);
                return (
                  <section key={provider.id} className="card" aria-label={provider.name}>
                    <header>
                      <h3>{provider.name}</h3>
                      <Tag>{ways[provider.step]}</Tag>
                      {provider.live ? <Tag tone="good">已启用</Tag> : <Tag>没启用</Tag>}
                      {provider.live && provider.draft && <Tag tone="warn">有改动还没启用</Tag>}
                    </header>
                    <dl>
                      <dt>模型和地址</dt>
                      <dd>
                        {settings.model ?? adapters[provider.adapter].name} · {settings.base_url}
                      </dd>
                      <dt>密钥</dt>
                      <dd>{settings.key_tail ? `尾号 ${settings.key_tail}` : '没有'}</dd>
                      <dt>公司和国家</dt>
                      <dd>
                        {settings.company ?? '没填公司'}，存在{countries(settings.stored_in)}，在
                        {countries(settings.computed_in)}处理
                      </dd>
                      <dt>用在</dt>
                      <dd>{used.map(({ name }) => name).join('、') || '还没有区域用它'}</dd>
                      <dt>核对日期</dt>
                      <dd>
                        {settings.checked ?? '没填'}{' '}
                        {settings.checked && Date.now() - Date.parse(settings.checked) > recheckAfterMs && (
                          <Tag tone="warn">过了半年，该重新核对了</Tag>
                        )}
                      </dd>
                      <dt>试一句</dt>
                      <dd>{checked(provider)}</dd>
                      {provider.draft && !!provider.missing.length && (
                        <>
                          <dt>启用前还缺</dt>
                          <dd>{provider.missing.map(name => named(facts, name)).join('、')}</dd>
                        </>
                      )}
                    </dl>
                    <div className="buttons">
                      <button type="button" onClick={() => setAsking({ kind: 'edit', provider })}>
                        改
                      </button>
                      <button
                        type="button"
                        title="发一句固定的话，不含用户内容，会花一点钱"
                        disabled={attempt.isPending || !settings.key_tail}
                        onClick={() => attempt.mutate(provider)}
                      >
                        试一句
                      </button>
                      {provider.draft && (
                        <button type="button" onClick={() => setAsking({ kind: 'enable', provider })}>
                          启用
                        </button>
                      )}
                      {provider.live && (
                        <button type="button" onClick={() => setAsking({ kind: 'disable', provider })}>
                          停用
                        </button>
                      )}
                      {!provider.live && !used.length && (
                        <button type="button" onClick={() => setAsking({ kind: 'remove', provider })}>
                          删除
                        </button>
                      )}
                    </div>
                  </section>
                );
              })}
            </>
          );
        }}
      </Loaded>
      {/* Outside, so that a list that could not be read again does not take a half-filled form with it. */}
      {setup.data && (
        <>
          {asking?.kind === 'region' && <EditRegion region={asking.region} close={close} />}
          {asking?.kind === 'edit' && (
            <EditProvider provider={asking.provider} lock={!!setup.data.server.lock} close={close} />
          )}
          {asking?.kind === 'route' && (
            <Choose region={asking.region} step={asking.step} setup={setup.data} close={close} />
          )}
          {asking?.kind === 'back' && (
            <Ask
              title={`${asking.region.name}：退回${ways[asking.step]}`}
              says={`换回「${asking.previous ? called(asking.previous) || '关掉' : '服务器 .env 里的'}」，从下一条消息开始。`}
              confirm="退回"
              done={switched('已经退回。', close)}
              close={close}
              errors={refusals}
              run={form =>
                api<{ told: boolean } | undefined>(
                  `/regions/${asking.region.code}/${asking.step}`,
                  {
                    providers: asking.previous,
                    shown: asking.region.routes[asking.step]!.providers,
                    reason: reasonIn(form)
                  },
                  switchMs
                )
              }
            >
              <Reason />
            </Ask>
          )}
          {asking?.kind === 'open' && (
            <Ask
              title={`${asking.region.opened ? '停止开放' : '开放注册'}：${asking.region.name}`}
              says={
                asking.region.opened
                  ? '不再接受这个区域的新注册。已经注册的人照常用。'
                  : '打开以后，管理员可以发这个区域的邀请码。真正能注册，还要服务器的邀请注册开着，这个区域的模型也通过了评测。'
              }
              confirm={asking.region.opened ? '停止开放' : '开放注册'}
              said={asking.region.opened ? '已停止开放。' : '已开放。'}
              close={close}
              errors={refusals}
              run={form =>
                api(`/regions/${asking.region.code}/open`, {
                  open: !asking.region.opened,
                  reason: reasonIn(form)
                })
              }
            >
              <Reason />
            </Ask>
          )}
          {(asking?.kind === 'enable' || asking?.kind === 'disable' || asking?.kind === 'remove') && (
            <Ask
              {...steps[asking.kind]}
              title={steps[asking.kind].title + asking.provider.name}
              said={undefined}
              done={switched(steps[asking.kind].said, close)}
              danger={asking.kind !== 'enable'}
              close={close}
              errors={refusals}
              run={form =>
                api<{ told: boolean } | undefined>(
                  `/providers/${asking.provider.id}/${asking.kind}`,
                  { reason: reasonIn(form) },
                  switchMs
                )
              }
            >
              <Reason />
            </Ask>
          )}
        </>
      )}
    </Page>
  );
}
