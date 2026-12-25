import type { Mock } from 'vitest';
import { BadGatewayException, BadRequestException, NotFoundException } from '@nestjs/common';
import type { Response } from 'express';
import { VendorIconsController } from '@/modules/vendor-icons/vendor-icons.controller';
import type { VendorIconsService } from '@/modules/vendor-icons/vendor-icons.service';

describe('VendorIconsController', () => {
  let service: { fetchIcon: Mock };
  let controller: VendorIconsController;
  let res: { setHeader: Mock; send: Mock };

  beforeEach(() => {
    service = { fetchIcon: vi.fn() };
    controller = new VendorIconsController(service as unknown as VendorIconsService);
    res = { setHeader: vi.fn(), send: vi.fn() };
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    [undefined, false],
    ['false', false],
    ['true', true],
    [' TRUE ', true],
  ])('says icons are on only when WEBSITE_ICONS_ENABLED is true (%s)', (value, enabled) => {
    vi.stubEnv('WEBSITE_ICONS_ENABLED', value);

    expect(controller.getStatus()).toEqual({ enabled });
  });

  it('sends the icon with a private cache header', async () => {
    const body = Buffer.from('png');
    service.fetchIcon.mockResolvedValue({ status: 'ok', body, contentType: 'image/png' });

    await controller.getIcon('netflix.com', res as unknown as Response);

    expect(res.setHeader).toHaveBeenCalledWith('Content-Type', 'image/png');
    expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', 'private, max-age=604800');
    expect(res.send).toHaveBeenCalledWith(body);
  });

  it.each([
    ['invalid', BadRequestException],
    ['missing', NotFoundException],
    ['unavailable', BadGatewayException],
  ])('maps %s to its http status', async (status, expected) => {
    service.fetchIcon.mockResolvedValue({ status });

    await expect(controller.getIcon('netflix.com', res as unknown as Response)).rejects.toThrow(
      expected,
    );
  });
});
