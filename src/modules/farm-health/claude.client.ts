import { Injectable } from '@nestjs/common';
import Anthropic from '@anthropic-ai/sdk';

/** One answer from a batch. */
export interface BatchAnswer {
  customId: string;
  /** Null when that request failed, expired or was cancelled. */
  message: Anthropic.Message | null;
}

/**
 * The few Claude API calls the farm health report makes. A thin layer so
 * tests can swap the client (`client`) and the service holds no SDK details.
 */
@Injectable()
export class ClaudeClient {
  /** Made on first use (reads ANTHROPIC_API_KEY); tests set it. */
  client?: Pick<Anthropic, 'messages'>;

  private get api() {
    return (this.client ??= new Anthropic());
  }

  /** Sends photo requests as one batch (half price; answers within 24 hours). */
  async submitBatch(requests: { customId: string; params: Anthropic.MessageCreateParamsNonStreaming }[]): Promise<string> {
    const batch = await this.api.messages.batches.create({
      requests: requests.map((r) => ({ custom_id: r.customId, params: r.params })),
    });
    return batch.id;
  }

  /** The batch's answers once it has ended; null while it is still running. */
  async batchAnswers(batchId: string): Promise<BatchAnswer[] | null> {
    const batch = await this.api.messages.batches.retrieve(batchId);
    if (batch.processing_status !== 'ended') return null;
    const out: BatchAnswer[] = [];
    for await (const r of await this.api.messages.batches.results(batchId)) {
      out.push({ customId: r.custom_id, message: r.result.type === 'succeeded' ? r.result.message : null });
    }
    return out;
  }

  /** One request, answered now. */
  ask(params: Anthropic.MessageCreateParamsNonStreaming): Promise<Anthropic.Message> {
    return this.api.messages.create(params);
  }
}
