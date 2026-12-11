export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface SendResult {
  /** Provider message id, when the provider returns one. */
  id: string | null;
}

export interface EmailTransport {
  readonly name: "resend" | "smtp" | "log";
  send(message: EmailMessage): Promise<SendResult>;
}

export class EmailDeliveryError extends Error {
  constructor(
    message: string,
    readonly transport: EmailTransport["name"],
    readonly status?: number,
    options?: { cause?: unknown }
  ) {
    super(message, options);
    this.name = "EmailDeliveryError";
  }
}
