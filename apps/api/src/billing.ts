import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpException,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { IsIn, IsString, MaxLength } from 'class-validator';
import { Request, Response } from 'express';
import Stripe from 'stripe';
import { AuthGuard, AuthenticatedRequest } from './auth';
import { PrismaService } from './prisma.service';

export class CheckoutDto {
  @IsString()
  @MaxLength(200)
  priceId!: string;

  @IsString()
  @MaxLength(500)
  successUrl!: string;

  @IsString()
  @MaxLength(500)
  cancelUrl!: string;
}

@Controller('billing')
export class BillingController {
  constructor(private readonly prisma: PrismaService) {}

  private stripe(): Stripe | null {
    if (!process.env.STRIPE_SECRET_KEY) return null;
    return new Stripe(process.env.STRIPE_SECRET_KEY);
  }

  @Get('status')
  status() {
    return {
      configured: Boolean(process.env.STRIPE_SECRET_KEY),
      currency: process.env.STRIPE_CURRENCY ?? 'usd',
      testMode: (process.env.STRIPE_SECRET_KEY ?? '').startsWith('sk_test_'),
    };
  }

  @Get('subscription')
  @UseGuards(AuthGuard)
  async subscription(@Req() request: AuthenticatedRequest) {
    return this.prisma.subscription.findFirst({
      where: { userId: request.userId },
      orderBy: { updatedAt: 'desc' },
    });
  }

  @Post('checkout')
  @UseGuards(AuthGuard)
  async checkout(@Req() request: AuthenticatedRequest, @Body() body: CheckoutDto) {
    const stripe = this.stripe();
    if (!stripe) throw new HttpException('Stripe is not configured.', HttpStatus.SERVICE_UNAVAILABLE);
    if (!body.successUrl.startsWith(process.env.WEB_ORIGIN ?? 'http://localhost:3000')) {
      throw new BadRequestException('Success URL must use the configured web origin');
    }
    if (!body.cancelUrl.startsWith(process.env.WEB_ORIGIN ?? 'http://localhost:3000')) {
      throw new BadRequestException('Cancel URL must use the configured web origin');
    }

    const user = await this.prisma.user.findUnique({ where: { id: request.userId } });
    if (!user) throw new BadRequestException('Account not found');
    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      customer_email: user.email,
      line_items: [{ price: body.priceId, quantity: 1 }],
      success_url: body.successUrl,
      cancel_url: body.cancelUrl,
      metadata: { userId: request.userId },
      subscription_data: { metadata: { userId: request.userId } },
    });
    return { url: session.url };
  }

  @Post('webhook')
  async webhook(
    @Req() request: Request & { rawBody?: Buffer },
    @Headers('stripe-signature') signature: string,
    @Res() response: Response,
  ) {
    const stripe = this.stripe();
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!stripe || !secret) {
      throw new HttpException('Stripe webhook is not configured.', HttpStatus.SERVICE_UNAVAILABLE);
    }
    if (!signature || !request.rawBody) throw new BadRequestException('Invalid Stripe webhook');

    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(request.rawBody, signature, secret);
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : 'Invalid webhook signature');
    }

    if (event.type === 'customer.subscription.created' ||
        event.type === 'customer.subscription.updated' ||
        event.type === 'customer.subscription.deleted') {
      const subscription = event.data.object as Stripe.Subscription;
      const userId = subscription.metadata.userId;
      if (userId) {
        await this.prisma.subscription.upsert({
          where: { id: subscription.id },
          create: {
            id: subscription.id,
            userId,
            stripeCustomerId: typeof subscription.customer === 'string' ? subscription.customer : subscription.customer.id,
            stripePriceId: subscription.items.data[0]?.price.id ?? null,
            status: subscription.status,
            currentPeriodEnd: new Date(subscription.items.data[0]?.current_period_end ? subscription.items.data[0].current_period_end * 1000 : Date.now()),
          },
          update: {
            stripeCustomerId: typeof subscription.customer === 'string' ? subscription.customer : subscription.customer.id,
            stripePriceId: subscription.items.data[0]?.price.id ?? null,
            status: subscription.status,
            currentPeriodEnd: subscription.items.data[0]?.current_period_end
              ? new Date(subscription.items.data[0].current_period_end * 1000)
              : null,
          },
        });
      }
    }

    return response.status(200).json({ received: true });
  }
}
