import {
  BadGatewayException,
  BadRequestException,
  Controller,
  Get,
  NotFoundException,
  Res,
} from '@nestjs/common';
import { ApiOperation, ApiResponse } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Response } from 'express';
import { SchemaParams } from '../../common/effect/schema-query';
import { SchemaResponse } from '../../common/effect/schema-response';
import { appError } from '../../common/errors/app-error';
import { VendorIconParams, WebsiteIconsStatus } from '../../contracts/requests/vendor-icons';
import { VendorIconsService } from './vendor-icons.service';
import { websiteIconsEnabled } from './website-icons.config';

// No workspace scope: an icon carries no tenant data. The global JwtAuthGuard
// still requires a signed-in user, so this is not an open proxy.
@Controller('vendor-icons')
export class VendorIconsController {
  constructor(private readonly vendorIconsService: VendorIconsService) {}

  @Get()
  @SchemaResponse(WebsiteIconsStatus)
  @ApiOperation({ summary: 'Whether this server fetches website icons' })
  getStatus(): WebsiteIconsStatus {
    return { enabled: websiteIconsEnabled() };
  }

  // A subscriptions table renders one icon per row, so a single page view fires
  // dozens of image requests; the global limit is sized for API calls.
  @Get(':domain')
  @SkipThrottle()
  @ApiOperation({ summary: 'Brand icon for a vendor domain' })
  @ApiResponse({ status: 200, description: 'A raster image' })
  @ApiResponse({ status: 400, description: 'Not a domain name' })
  @ApiResponse({ status: 404, description: 'No icon published for this domain' })
  @ApiResponse({ status: 502, description: 'Icon provider unavailable' })
  async getIcon(
    @SchemaParams(VendorIconParams) { domain }: VendorIconParams,
    @Res() res: Response,
  ) {
    const icon = await this.vendorIconsService.fetchIcon(domain);
    if (icon.status === 'invalid') {
      throw new BadRequestException(appError('VENDOR_ICON_DOMAIN_INVALID'));
    }
    // 404 rather than a placeholder: it fires the <img> error handler, which is
    // how the client falls back to initials.
    if (icon.status === 'missing') {
      throw new NotFoundException(appError('VENDOR_ICON_NOT_FOUND'));
    }
    if (icon.status === 'unavailable') {
      throw new BadGatewayException(appError('VENDOR_ICONS_UNAVAILABLE'));
    }

    res.setHeader('Content-Type', icon.contentType);
    // private: the response sits behind the session cookie.
    res.setHeader('Cache-Control', 'private, max-age=604800');
    return res.send(icon.body);
  }
}
