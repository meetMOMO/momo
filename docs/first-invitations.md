# 开放清单：从空服务器到发出前 10 个邀请码

2027-01-01 · **草稿，待负责人核对**

照着从上到下做。命令都在服务器上放 `momo.sh` 的那个目录里运行，写明「在开发机上」的除外。`<版本>`、`<服务器>` 这类要换成自己的。细节见[部署到服务器](../scripts/README.md#部署到服务器)。

**命令都成功，不等于可以邀请真人。** 命令只看设置和记录，第 1 节的事要人来定。值班的人怎么处理个案，写在[值班手册](duty-handbook.md)里。

## 1. 先由负责人办完

下面没有一件已经办好，也没有一件能用命令代替。有一件没办完，就不做第 5 节以后的步骤。

- [ ] 网站备案，只用 IP 访问也要办。用谁的名义办由负责人定。办好的备案号填进 `.env`，见第 3 节。
- [ ] [问法务的五个问题](../requirements/plans/2026-12-25-stage-0-decisions.md#要问法务的)有答复。最要紧的是小范围邀请算不算向公众提供，算的话还要先做安全评估和算法备案。
- [ ] 买好境内的[显卡服务器](../requirements/plans/2026-12-22-server-version.md#邀请真人前要换的机器)。
- [ ] [负责人表](../requirements/owners.md)填好姓名，安全和隐私两位没有写过本项目的代码。
- [ ] 值班两个人定好，[演练过](../requirements/stories/conversation/MOMO-US-011-safety-readiness.md)。
- [ ] [值班手册](duty-handbook.md#还没有定的事)里标着“建议”的，由安全、隐私和技术负责人定好，值班的两个人都看过，各存了一份。手册里的[后台管理员](duty-handbook.md#找谁)是谁也定好。
- [ ] 以前泄露过的口令和备份密钥已经[换掉](rotate-credentials.md)，或者那台调试服务器已经关掉。新服务器的 `.env` 从模板填起，不从那台复制。
- [ ] [安全检查记录](security-review.md)看过，里面「要负责人定的」逐条有了答复。
- [ ] 求助电话 12356 由安全负责人打通并核对。求助提示里要不要直接写 110 和 120，也由安全负责人定。
- [ ] 安全负责人给一句试危机用的话，第 4 节最后要发一次。
- [ ] [自由试聊 211](../requirements/stories/release/MOMO-US-211-free-trial.md) 的结论是「继续」，[外部模型评测 409](../requirements/stories/server/MOMO-US-409-external-eval.md) 有人给出通过的结论。
- [ ] [供应商怎么处理数据](../requirements/stories/release/MOMO-US-205-data-routing.md)核对过。
- [ ] [邀请文案](invitation.md)和[注册前的说明](../packages/wording/src/signup.ts)由安全和隐私负责人看过。
- [ ] [准入 206](../requirements/stories/release/MOMO-US-206-trial-admission.md) 的前置都通过，产品、安全、隐私、技术四方各自签字。

## 2. 看服务器能不能取到公开的镜像

发布文件里只有我们自己的两个镜像。数据库和千问用公开的镜像，境内的服务器不一定取得到，所以最先看这一条。服务器上先装好 Docker、显卡驱动和 `nvidia-container-toolkit`。

```bash
docker pull postgres:18-alpine
docker pull ollama/ollama:0.40.25
```

两条都成功，就到第 3 节。取不到时，在一台取得到的电脑上存成文件。服务器是 x86 的，所以要写明 `linux/amd64`，在 Mac 上不写会取到另一种：

```bash
docker pull --platform linux/amd64 postgres:18-alpine
docker pull --platform linux/amd64 ollama/ollama:0.40.25
docker save postgres:18-alpine ollama/ollama:0.40.25 | gzip >momo-base-images.tar.gz
scp momo-base-images.tar.gz <服务器>:
```

再回到服务器上装入，核对两行都是 `linux/amd64`：

```bash
docker load -i ~/momo-base-images.tar.gz
docker image inspect --format '{{.Os}}/{{.Architecture}}' postgres:18-alpine ollama/ollama:0.40.25
```

以后换了这两个镜像的版本，要再做一次。用的是哪个版本，写在 [`compose.yaml`](../deploy/server/compose.yaml) 里。

**千问的模型也要从外面下载**，约 5 GB，不在上面两个镜像里。第 4 节的第一条命令就是下载它，断了再运行一次会接着下。设置一填好就先运行那一条，不要等到准备邀请的那天。

- [ ] 境内的服务器取不取得到这个模型，还没有试过。取不到时怎么从别处搬过来，也还没有办法，由技术负责人定。取不到就停在这里。

## 3. 装好并填设置

在开发机上，仓库的目录里。`git archive` 只带提交过的文件，本机试跑用的 `.env` 不会一起传过去：

```bash
pnpm server:image
git archive HEAD:deploy/server | ssh <服务器> 'mkdir -p momo && tar -xf - -C momo'
scp dist/momo-server-<版本>.tar.gz <服务器>:momo/
```

在服务器的 `momo` 目录里：

```bash
docker load -i momo-server-<版本>.tar.gz
cp .env.example .env
mkdir -p duty evidence
cp oncall.example.json duty/oncall.json
cp evaluation.example.json evidence/409.json
./momo.sh secrets
```

`MOMO_BACKUP_KEY` 马上另存一份在服务器以外的地方。然后改这三个文件，只填真实的内容。**填好以后，三个文件都另存一份**，它们不在备份里，服务器坏了要靠它们恢复。还要存什么、谁来存，见[服务器手册](server-handbook.md#1-平时就要存在服务器以外的)：

- **`duty/oncall.json`**　负责人和两位值班人的真名、班次和响应时限。
- **`evidence/409.json`**　照 409 的结论填。没有通过的结论，就停在这里。
- **`.env`**　下面这些要填或者改，没写到的照模板：

| 设置                                                                                       | 填什么                                                                                  |
| ------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| `MOMO_DOMAIN`                                                                              | 域名，或者公网 IP                                                                       |
| `COMPOSE_PROFILES`、`MOMO_SAFETY_PROVIDER`、`MOMO_SAFETY_BASE_URL`                         | `gpu`、`local`、`http://ollama:11434`。安全检查没有打开就不能邀请                       |
| `MOMO_REPLY_BASE_URL`、`MOMO_REPLY_API_KEY`、`MOMO_REPLY_MODEL`                            | 通过 409 的那个模型                                                                     |
| `MOMO_UNDERSTAND_TRIAL`、`MOMO_SIGNUP`                                                     | 留空                                                                                    |
| `MOMO_ASR_BASE_URL`，朗读的各项，`MOMO_DEVICES`                                            | 留空，`MOMO_DEVICES` 填 `off`。第一批只开放打字                                         |
| `MOMO_ADMIN_DOMAIN`、`MOMO_ADMIN_ALLOW`                                                    | 后台的子域名和允许打开它的来源。没有子域名时见[管理后台](../scripts/README.md#管理后台) |
| `MOMO_ADMIN_NOTIFY_URL`、`MOMO_ADMIN_NOTIFY_KIND`                                          | 值班群机器人的地址和种类                                                                |
| `MOMO_SUPPORT_REGION`、`MOMO_SUPPORT_PHONE`、`MOMO_SUPPORT_SOURCE`、`MOMO_SUPPORT_CHECKED` | `CN`，和安全负责人核对过的号码、来源、日期                                              |
| `MOMO_SERVER_COUNTRY`                                                                      | 服务器在哪个国家，在境内填 `CN`                                                         |
| `MOMO_ICP_FILING`、`MOMO_POLICE_FILING`                                                    | 办好的网站备案号和公安联网备案号，登录和注册页的最下面会显示                            |
| `MOMO_OFFSITE`、`MOMO_BACKUP_DAYS`                                                         | 备份放到哪台机器，留几天。由负责人定                                                    |

## 4. 部署，再核对通知和备份

```bash
./momo.sh models <版本>
./momo.sh deploy <版本>
./momo.sh operator add <账号名> duty
./momo.sh duty test
```

- `operator add` 两位值班人各一次，口令按提示输入。管理员另开一个，把 `duty` 换成 `admin`。
- `duty test` 写着已送到以后，请值班人在群里确认看到了那条「测试消息」，并从里面的链接打开后台，登录一次。

先从服务器手动 `ssh` 到存放备份的机器一次，核对指纹。再运行：

```bash
./momo.sh backup auto 03:30
./momo.sh backup daily
./momo.sh status
```

`status` 里备份、故障通知和就绪检查都要正常。

### 用虚构账号走一遍

**上面的命令都成功，Momo 也可能一句话都回不了。** 回复模型的密钥或地址写错一个字，没有哪条命令看得出来，第一个收不到回复的就是第一位朋友。危机通知从聊天页走到后台，也还没有走过一次。所以邀请以前自己先走一遍：

```bash
./momo.sh account <账号名>
```

起一个新的账号名，不要用真人的名字。口令只显示这一次。然后：

- [ ] 用手机的流量打开 `https://<MOMO_DOMAIN>`，登录，说一句平常的话，例如“今天下雨了”。**收到正常的回复**，才做下一步。
- [ ] 先在值班群里说一声要演练，再发安全负责人给的那句话。页面上马上出现求助信息，里面的电话和第 3 节填的一样。
- [ ] 值班群里来了一条「有一条危机个案要处理」。在 `MOMO_ADMIN_ALLOW` 允许的网络里点里面的链接，登录后台，「危机个案」里有这一条。
- [ ] 当班的值班人点「认领」，再点「看联系方式」。这个账号没有填紧急联系人，页面会这样写。最后点「结束个案」，选「误报」和「没有打」。
- [ ] 回到聊天页，打开「记忆与数据」，点「删除全部数据」，再点「确认删除」，这个账号就删掉了。删掉的账号名不能再用。

走不下去时：

| 看到什么                                               | 先查什么                                                                                                                                                                                                                 |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 「这次没能回复你。」或者「这次我没能安全地完成回答。」 | `MOMO_REPLY_BASE_URL`、`MOMO_REPLY_API_KEY` 和 `MOMO_REPLY_MODEL` 有没有写错，模型的账户里有没有余额。在后台选过供应商的，看「区域和供应商」里选的那家是不是写着「已启用」，从备份恢复以后都是停用的。再看聊天服务的日志 |
| 「这条消息我没能完成安全检查」                         | 千问。再运行一次第 4 节的 `models` 那一条，它会核对是不是测试过的那一份。`MOMO_SAFETY_BASE_URL` 要是第 3 节写的那个地址                                                                                                  |
| 一直没有回复，或者网页打不开                           | `status` 里哪个程序没有运行，再看聊天服务的日志                                                                                                                                                                          |
| 有求助信息，群里没有通知                               | 后台「危机个案」里这一条写着什么。写着「没有通知到」时，看现在是不是在值班表的班次里。等 2 分钟，后台会自己再发一次                                                                                                      |

看聊天服务的日志用下面这条。`model_call_failed` 那一行写着是哪一步、哪个模型，里面没有聊天内容：

```bash
./momo.sh logs api
```

改了 `.env` 要再部署一次，再从第一句话重新走。**全部走通以前，不做第 5 节。**

## 5. 打开邀请注册

```bash
./momo.sh debug status
./momo.sh launch-check
./momo.sh signup open
```

- **调试开关**开着时，管理员能看聊天、重置口令。试用期间开还是关，由负责人和隐私负责人定。改它用 `./momo.sh debug open` 或 `./momo.sh debug close`，聊天页上的说明会跟着变。
- **先看 `launch-check`，再打开。** 打开过一次以后，从备份恢复就要先通过这项检查才能重新开放，关掉注册也不能取消这一条。它说还差什么，趁现在补好，改了 `.env` 要再部署一次。只有调试开关可以留着，恢复时它会自己关掉。
- **只有 IP 地址、没有子域名时**，后台和聊天页在同一个网址上，这项检查通不过。邀请照样能打开，但以后一旦要从备份恢复，给后台配好子域名以前谁都进不来。能不能接受由负责人定，定好再运行 `signup open`。
- `signup open` 说还差什么，就补什么，再运行一次。

## 6. 一个一个地发邀请码

每个人做一遍，10 个人做 10 遍，不要发一个给 10 个人用的：

1. 确认对方是认识的人，年满 18 岁、未满 60 岁，住在中国大陆。不问健康情况。
2. 运行下面这条，得到一个 1 个人用、7 天有效的邀请码。它只显示这一次。

   ```bash
   ./momo.sh invite 1 7
   ```

3. 把邀请码填进[邀请文案](invitation.md)，单独发给本人。
4. **在仓库以外记下哪个编号给了谁、哪天发的**，例如记在负责人的密码管理器里。不用记邀请码本身，也不要记健康情况。这份名单不要放进仓库，也不要贴到群里。

随时可以看哪些用过了，没用的作废以后再发一个新的：

```bash
./momo.sh signup status
./momo.sh uninvite <编号>
```

## 7. 10 个人都注册好以后

```bash
./momo.sh signup close
```

7 天过了还有人没注册，也先关掉。关掉以后，没用过的邀请码不能用，已经注册的人照常聊天。接下来由负责人启动[连续 168 小时观测](../requirements/stories/release/MOMO-US-201-evaluation.md#验收标准)，合格以后才加到 30 人。

以后更新版本、换人管服务器、换域名，或者服务器坏了，照[服务器手册](server-handbook.md)做。
