CREATE TABLE "sectors" (
	"code" text PRIMARY KEY NOT NULL,
	"label" text NOT NULL,
	"plural" text NOT NULL,
	"icon" text NOT NULL,
	"color" text NOT NULL,
	"services" jsonb NOT NULL,
	"rules" jsonb NOT NULL,
	"documents" jsonb NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"built_in" boolean DEFAULT false NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "brand_color" text;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "accent_color" text;