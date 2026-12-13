import handler from "vinext/server/fetch-handler";
import { runSingleQueueStage } from "@/lib/agents/pipeline";
import { runWithCloudflareEnv, type CloudflareRuntimeEnv, type ScanStageMessage } from "@/lib/cf-env";
import { getDataStore } from "@/lib/db";

const worker = {
  async fetch(
    request: Request,
    env: CloudflareRuntimeEnv,
    ctx: ExecutionContext
  ): Promise<Response> {
    return runWithCloudflareEnv(env, () =>
      (handler as { fetch: (req: Request, env: unknown, ctx: ExecutionContext) => Promise<Response> }).fetch(
        request,
        env,
        ctx
      )
    );
  },

  async queue(
    batch: MessageBatch<ScanStageMessage>,
    env: CloudflareRuntimeEnv
  ): Promise<void> {
    await runWithCloudflareEnv(env, async () => {
      const store = getDataStore();
      for (const message of batch.messages) {
        const result = await runSingleQueueStage(
          store,
          message.body,
          env.SCAN_QUEUE,
          `cf-queue-${message.id.slice(0, 8)}`
        );
        if (result.outcome === "requeued") {
          message.retry({ delaySeconds: result.delaySeconds });
        } else {
          message.ack();
        }
      }
    });
  },
};

export default worker;
