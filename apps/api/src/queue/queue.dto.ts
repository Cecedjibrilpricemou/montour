import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { GuineaPhone } from '../contact-rules.js';
import {
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';
import {
  Channel,
  Language,
  UiLanguage,
  RejectOutcome,
  TicketPriority,
  TicketStatus,
} from '@qms/shared';

const values = <T extends Record<string, string>>(o: T) =>
  Object.values(o) as T[keyof T][];

export class TakeTicketDto {
  @ApiProperty({ format: 'uuid', description: 'Service choisi à la borne' })
  @IsUUID()
  serviceId: string;

  @ApiPropertyOptional({ enum: values(TicketPriority), default: 'NORMAL' })
  @IsOptional()
  @IsIn(values(TicketPriority))
  priority?: TicketPriority;

  @ApiPropertyOptional({
    enum: values(Language),
    default: 'fr',
    description: 'Langue choisie à la borne',
  })
  @IsOptional()
  @IsIn(values(Language))
  language?: Language;

  @ApiPropertyOptional({ enum: values(Channel), default: 'KIOSK' })
  @IsOptional()
  @IsIn(values(Channel))
  channel?: Channel;

  @ApiPropertyOptional({
    example: '625-45-33-44',
    description: 'Numéro guinéen, avec ou sans +224 ; enregistré « +224 625-45-33-44 ». Jamais affiché.',
  })
  @IsOptional()
  @GuineaPhone()
  phone?: string;
}

export class TicketReceiptDto {
  @ApiProperty({ format: 'uuid' }) id: string;
  @ApiProperty({ example: 'C-045' }) number: string;
  @ApiProperty({ format: 'uuid' }) serviceId: string;
  @ApiProperty({ example: 'Caisse' }) serviceName: string;
  @ApiProperty({ enum: values(TicketPriority) }) priority: string;
  @ApiProperty({ example: 3, description: 'Personnes devant' })
  peopleAhead: number;
  @ApiProperty({ example: 12, description: 'Attente estimée (minutes)' })
  estimatedWaitMinutes: number;
  @ApiProperty() createdAt: Date;
}

export class TicketDto {
  @ApiProperty({ format: 'uuid' }) id: string;
  @ApiProperty({ format: 'uuid' }) agencyId: string;
  @ApiProperty({ example: 'C-045' }) number: string;
  @ApiProperty({ format: 'uuid' }) serviceId: string;
  @ApiProperty({ enum: values(TicketPriority) }) priority: string;
  @ApiProperty({ enum: values(TicketStatus) }) status: string;
  @ApiProperty({ enum: values(Channel) }) channel: string;
  @ApiProperty({ enum: values(Language) }) language: string;
  @ApiProperty() callCount: number;
  @ApiProperty({ nullable: true }) counterId: string | null;
  @ApiProperty({ nullable: true }) agentId: string | null;
  @ApiProperty({ nullable: true }) offeredToUserId: string | null;
  @ApiProperty({ nullable: true }) offerExpiresAt: Date | null;
  @ApiProperty() createdAt: Date;
  @ApiProperty({ nullable: true }) calledAt: Date | null;
  @ApiProperty({ nullable: true }) servingAt: Date | null;
  @ApiProperty({ nullable: true }) closedAt: Date | null;
}

export class RejectTicketDto {
  @ApiProperty({
    example: 'Pièce d’identité manquante',
    description: 'Obligatoire (slide 6)',
  })
  @IsString()
  @MinLength(2)
  @MaxLength(500)
  comment: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Motif de rejet paramétré',
  })
  @IsOptional()
  @IsUUID()
  reasonId?: string;

  @ApiPropertyOptional({
    enum: values(RejectOutcome),
    default: 'REQUEUE',
    description: 'Retour en file, transfert ou annulation',
  })
  @IsOptional()
  @IsIn(values(RejectOutcome))
  outcome?: RejectOutcome;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Obligatoire si outcome = TRANSFER',
  })
  @IsOptional()
  @IsUUID()
  targetServiceId?: string;
}

export class TransferTicketDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  targetServiceId: string;
}

export class CommentDto {
  @ApiProperty({ example: 'Client parti' })
  @IsString()
  @MinLength(2)
  @MaxLength(500)
  comment: string;
}

export class OptionalCommentDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  comment?: string;
}

export class KioskServiceDto {
  @ApiProperty({ format: 'uuid' }) id: string;
  @ApiProperty({ example: 'C' }) prefix: string;
  @ApiProperty({
    example: { fr: 'Caisse' },
    description: 'Libellés par langue (fr, en, sus, emk, fuf)',
  })
  name: Record<string, string>;
  @ApiProperty({ example: 'cash' }) icon: string;
  @ApiProperty({ example: '#1f6feb' }) color: string;
  @ApiProperty({ example: 5, description: 'Tickets en attente pour ce service' }) waiting: number;
  @ApiProperty({ example: 12, description: 'Attente estimée pour un ticket pris maintenant (min)' })
  estimatedWaitMinutes: number;
}

export class KioskConfigDto {
  @ApiProperty({ format: 'uuid' }) agencyId: string;
  @ApiProperty() agencyName: string;
  @ApiProperty({ type: [KioskServiceDto] }) services: KioskServiceDto[];
  @ApiProperty({ enum: values(TicketPriority), isArray: true })
  priorities: string[];
  @ApiProperty({ enum: values(UiLanguage), isArray: true, description: 'Langues proposées à la borne' })
  languages: string[];
}

export class CallDto {
  @ApiProperty({ format: 'uuid' }) ticketId: string;
  @ApiProperty({ example: 'C-045' }) number: string;
  @ApiProperty({ example: 'Guichet 3' }) counterLabel: string;
  @ApiProperty({ example: 'Caisse', description: 'Dans la langue du ticket' }) serviceName: string;
  @ApiProperty({ example: '#1f6feb' }) serviceColor: string;
  @ApiProperty({ enum: values(Language), description: 'Langue choisie à la borne : celle de l’annonce' })
  language: string;
  @ApiProperty() calledAt: Date;
}

export class WaitingDto {
  @ApiProperty({ example: 'C' }) prefix: string;
  @ApiProperty({ example: '#1f6feb' }) color: string;
  @ApiProperty({ example: 5, description: 'Tickets en attente' }) count: number;
}

export class DeskQueueDto {
  @ApiProperty({ format: 'uuid' }) serviceId: string;
  @ApiProperty({ example: 'C' }) prefix: string;
  @ApiProperty({ example: '#1f6feb' }) color: string;
  @ApiProperty({ example: 5, description: 'Personnes en attente' }) waiting: number;
  @ApiProperty({ type: String, nullable: true, description: 'Ticket le plus ancien de la file' }) oldestAt: string | null;
}

export class DeskNextDto {
  @ApiProperty({ example: 'C-025' }) number: string;
  @ApiProperty({ format: 'uuid' }) serviceId: string;
  @ApiProperty({ enum: values(TicketPriority) }) priority: string;
  @ApiProperty() createdAt: string;
}

export class AgentDeskDto {
  @ApiProperty({ type: [DeskQueueDto] }) queue: DeskQueueDto[];
  @ApiProperty({ type: [DeskNextDto], description: 'Trois prochains dans l’ordre de passage' }) next: DeskNextDto[];
  @ApiProperty({ example: 23 }) servedToday: number;
  @ApiProperty({ type: Number, nullable: true, example: 4, description: 'Durée moyenne de service, en minutes' })
  averageMinutes: number | null;
}

export class DisplayDto {
  @ApiProperty({
    type: CallDto,
    nullable: true,
    description: 'Dernier appel, mis en évidence',
  })
  current: CallDto | null;
  @ApiProperty({ type: [CallDto], description: '5 derniers appels (slide 6)' })
  recent: CallDto[];
  @ApiProperty({ example: 'Agence de Kaloum' }) agencyName: string;
  @ApiProperty({ type: [WaitingDto], description: 'Personnes en attente par service actif' })
  waiting: WaitingDto[];
}

export class CounterDto {
  @ApiProperty({ format: 'uuid' }) id: string;
  @ApiProperty({ format: 'uuid' }) agencyId: string;
  @ApiProperty({ example: 'Guichet 1' }) label: string;
  @ApiProperty({ enum: ['OPEN', 'PAUSED', 'CLOSED'] }) status: string;
  @ApiProperty({ nullable: true }) currentAgentId: string | null;
}

export class CounterDisplayDto {
  @ApiProperty({ example: 'Guichet 3' }) label: string;
  @ApiProperty({ enum: ['OPEN', 'PAUSED', 'CLOSED'] }) status: string;
  @ApiProperty({ type: CallDto, nullable: true, description: 'Numéro appelé ou en cours à ce guichet' })
  current: CallDto | null;

  @ApiProperty({
    nullable: true,
    description: "Agent présent, selon le réglage de l'agence (`counterAgentDisplay`)",
    example: { name: 'Mariama D.', photoUrl: '/api/agencies/…/counters/…/agent-photo?v=1767000000000' },
  })
  agent: { name: string; photoUrl: string | null } | null;
}

/** Couleurs du client d'une agence, pour la borne et les écrans. */
export class BrandDto {
  @ApiProperty({ nullable: true, type: String, example: '#c8102e' }) color: string | null;
  @ApiProperty({ nullable: true, type: String, example: '#ffffff' }) accent: string | null;
}
