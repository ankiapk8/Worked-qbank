// Stripe webhook handler removed — Stripe integration has been disabled
export class WebhookHandlers {
  static async processWebhook(_payload: Buffer, _signature: string): Promise<void> {
    throw new Error("Stripe integration has been removed");
  }
}
