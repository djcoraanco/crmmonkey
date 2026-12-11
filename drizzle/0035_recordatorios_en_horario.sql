CREATE TABLE "held_follow_up" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"conversation_id" text NOT NULL,
	"texto" text NOT NULL,
	"send_at" timestamp NOT NULL,
	"status" text DEFAULT 'pendiente' NOT NULL,
	"motivo" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_profile" ADD COLUMN "follow_up_times" jsonb;--> statement-breakpoint
ALTER TABLE "held_follow_up" ADD CONSTRAINT "held_follow_up_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "held_follow_up" ADD CONSTRAINT "held_follow_up_conversation_id_conversation_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversation"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "held_follow_up_due_idx" ON "held_follow_up" USING btree ("status","send_at");--> statement-breakpoint
CREATE INDEX "held_follow_up_conv_idx" ON "held_follow_up" USING btree ("organization_id","conversation_id");