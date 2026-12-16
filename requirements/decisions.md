# 决策记录

## D-01 交付与数据边界

[技术计划](../README.md#2-总体架构)和[部署规划](plans/deployment.md#首轮部署范围)均要求模型草稿留在服务端。普通回复经过全文审核、事务提交和可见性复查后才能交付。PostgreSQL 保存业务记录，删除和撤销授权对重连、重试、后台写回及语音同样生效。

## D-02 后台调度待验证

首轮让处理器轮询 PostgreSQL outbox，保留定时补扫。需要额外调度时再对比 Trigger.dev 唤醒方式，两者共用[事件领取与写回规则](plans/deployment.md#后台事件与删除)。按[事件故事](stories/memory/EMBER-US-101-outbox.md)验证故障恢复和库内幂等，另评估延迟、费用与数据流向。

## D-03 独立 Beta

问候与语音各有独立开关、授权和验收。两个开关均关闭时应能独立验证和发布文本版。详细行为见[独立 Beta](../README.md#5-独立-beta)。

## D-04 部署环境与供应商

采用[评审后的部署规划](plans/deployment.md)。API 和后台处理器独立运行，复用同一业务数据库。Supabase 和 Cloudflare 按实际启用的服务分别评估，地区、容量和副本数由[部署演练](stories/release/EMBER-US-204-deployment.md)确定。[外部数据流验证](stories/release/EMBER-US-205-data-routing.md)覆盖正常请求、故障切换和日志导出。
