export interface SendEmailOptions {
  apiKey: string;
  from: {
    name: string;
    email: string;
  };
  to: string;
  subject: string;
  html: string;
}

export interface SendEmailResult {
  success: boolean;
  error?: string;
  messageId?: string;
}

export interface EmailProvider {
  name: string;
  send(options: SendEmailOptions): Promise<SendEmailResult>;
}
