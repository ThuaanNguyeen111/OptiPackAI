import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import { AurelleWebhookPublisher } from './aurelle-webhook.publisher';

describe('AurelleWebhookPublisher — shop khác AURELLE (AOFP-393)', () => {
  afterEach(() => jest.restoreAllMocks());

  it('CHOPHIEN_WEBHOOK_URL để trống thì gửi về URL mặc định, không bỏ webhook', () => {
    const post = jest.spyOn(axios, 'post').mockResolvedValue({});
    const config = new ConfigService({ PORT: '3000', CHOPHIEN_WEBHOOK_URL: '', CHOPHIEN_APP_KEY: 'key', CHOPHIEN_APP_SECRET: 'secret', CHOPHIEN_SELLER_ID: '200000000201' });
    new AurelleWebhookPublisher(config, 'chophien').notifyOrderChanged(1, 'pending');
    expect(post).toHaveBeenCalledWith('http://localhost:3000/marketplace/webhooks/chophien', expect.any(String), expect.any(Object));
  });
});
