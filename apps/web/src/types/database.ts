export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      ability_roll_uses: {
        Row: {
          campaign_id: string;
          character_id: string | null;
          roll_id: string;
          used_at: string;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          character_id?: string | null;
          roll_id: string;
          used_at?: string;
        };
        Update: {
          campaign_id?: string;
          character_id?: string | null;
          roll_id?: string;
          used_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'ability_roll_uses_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'ability_roll_uses_character_id_fkey';
            columns: ['character_id'];
            isOneToOne: false;
            referencedRelation: 'characters';
            referencedColumns: ['id'];
          },
        ];
      };
      battle_features: {
        Row: {
          cover_level: string | null;
          created_at: string;
          id: string;
          kind: string;
          label: string;
          map_id: string;
          points: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          cover_level?: string | null;
          created_at?: string;
          id?: string;
          kind: string;
          label?: string;
          map_id: string;
          points: NonNullable<Json>;
        };
        Update: {
          cover_level?: string | null;
          created_at?: string;
          id?: string;
          kind?: string;
          label?: string;
          map_id?: string;
          points?: NonNullable<Json>;
        };
        Relationships: [
          {
            foreignKeyName: 'battle_features_map_id_fkey';
            columns: ['map_id'];
            isOneToOne: false;
            referencedRelation: 'maps';
            referencedColumns: ['id'];
          },
        ];
      };
      calendars: {
        Row: {
          campaign_id: string;
          definition: NonNullable<Json>;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          definition: NonNullable<Json>;
          updated_at?: string;
        };
        Update: {
          campaign_id?: string;
          definition?: NonNullable<Json>;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'calendars_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: true;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
        ];
      };
      campaign_secrets: {
        Row: {
          campaign_id: string;
          invite_code: string;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          invite_code: string;
        };
        Update: {
          campaign_id?: string;
          invite_code?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'campaign_secrets_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: true;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
        ];
      };
      campaign_spotlight: {
        Row: {
          campaign_id: string;
          group_id: string | null;
          summary: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          group_id?: string | null;
          summary?: string;
          updated_at?: string;
        };
        Update: {
          campaign_id?: string;
          group_id?: string | null;
          summary?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'campaign_spotlight_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: true;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'campaign_spotlight_group_id_fkey';
            columns: ['group_id'];
            isOneToOne: false;
            referencedRelation: 'party_groups';
            referencedColumns: ['id'];
          },
        ];
      };
      campaigns: {
        Row: {
          created_at: string;
          deleted_at: string | null;
          game_seconds: number;
          id: string;
          name: string;
          next_session_at: string | null;
          owner_id: string;
          rules_edition: string;
          settings: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          deleted_at?: string | null;
          game_seconds?: number;
          id?: string;
          name: string;
          next_session_at?: string | null;
          owner_id?: string;
          rules_edition?: string;
          settings?: NonNullable<Json>;
        };
        Update: {
          created_at?: string;
          deleted_at?: string | null;
          game_seconds?: number;
          id?: string;
          name?: string;
          next_session_at?: string | null;
          owner_id?: string;
          rules_edition?: string;
          settings?: NonNullable<Json>;
        };
        Relationships: [];
      };
      character_details: {
        Row: {
          campaign_id: string;
          character_id: string;
          data: NonNullable<Json>;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          character_id: string;
          data?: NonNullable<Json>;
          updated_at?: string;
        };
        Update: {
          campaign_id?: string;
          character_id?: string;
          data?: NonNullable<Json>;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'character_details_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'character_details_character_id_fkey';
            columns: ['character_id'];
            isOneToOne: true;
            referencedRelation: 'characters';
            referencedColumns: ['id'];
          },
        ];
      };
      character_drafts: {
        Row: {
          campaign_id: string;
          data: NonNullable<Json>;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          data?: NonNullable<Json>;
          updated_at?: string;
          user_id?: string;
        };
        Update: {
          campaign_id?: string;
          data?: NonNullable<Json>;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'character_drafts_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
        ];
      };
      character_feature_uses: {
        Row: {
          campaign_id: string;
          character_id: string;
          updated_at: string;
          used: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          character_id: string;
          updated_at?: string;
          used?: NonNullable<Json>;
        };
        Update: {
          campaign_id?: string;
          character_id?: string;
          updated_at?: string;
          used?: NonNullable<Json>;
        };
        Relationships: [
          {
            foreignKeyName: 'character_feature_uses_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'character_feature_uses_character_id_fkey';
            columns: ['character_id'];
            isOneToOne: true;
            referencedRelation: 'characters';
            referencedColumns: ['id'];
          },
        ];
      };
      character_spell_state: {
        Row: {
          campaign_id: string;
          character_id: string;
          concentration: Json | null;
          prepare_open: boolean;
          slots_used: number[];
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          character_id: string;
          concentration?: Json | null;
          prepare_open?: boolean;
          slots_used?: number[];
          updated_at?: string;
        };
        Update: {
          campaign_id?: string;
          character_id?: string;
          concentration?: Json | null;
          prepare_open?: boolean;
          slots_used?: number[];
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'character_spell_state_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'character_spell_state_character_id_fkey';
            columns: ['character_id'];
            isOneToOne: true;
            referencedRelation: 'characters';
            referencedColumns: ['id'];
          },
        ];
      };
      characters: {
        Row: {
          campaign_id: string;
          conditions: string[];
          created_at: string;
          entity_id: string | null;
          exhaustion: number;
          id: string;
          level_applied: number;
          name: string;
          owner_id: string | null;
          sheet: NonNullable<Json>;
          xp: number;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          conditions?: string[];
          created_at?: string;
          entity_id?: string | null;
          exhaustion?: number;
          id?: string;
          level_applied?: number;
          name: string;
          owner_id?: string | null;
          sheet?: NonNullable<Json>;
          xp?: number;
        };
        Update: {
          campaign_id?: string;
          conditions?: string[];
          created_at?: string;
          entity_id?: string | null;
          exhaustion?: number;
          id?: string;
          level_applied?: number;
          name?: string;
          owner_id?: string | null;
          sheet?: NonNullable<Json>;
          xp?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'characters_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'characters_entity_id_fkey';
            columns: ['entity_id'];
            isOneToOne: true;
            referencedRelation: 'entities';
            referencedColumns: ['id'];
          },
        ];
      };
      check_answers: {
        Row: {
          answered_at: string;
          character_id: string;
          request_id: string;
          roll_id: string;
        };
        ComputedFields: never;
        Insert: {
          answered_at?: string;
          character_id: string;
          request_id: string;
          roll_id: string;
        };
        Update: {
          answered_at?: string;
          character_id?: string;
          request_id?: string;
          roll_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'check_answers_character_id_fkey';
            columns: ['character_id'];
            isOneToOne: false;
            referencedRelation: 'characters';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'check_answers_request_id_fkey';
            columns: ['request_id'];
            isOneToOne: false;
            referencedRelation: 'check_requests';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'check_answers_roll_id_fkey';
            columns: ['roll_id'];
            isOneToOne: false;
            referencedRelation: 'rolls';
            referencedColumns: ['id'];
          },
        ];
      };
      check_requests: {
        Row: {
          campaign_id: string;
          character_ids: string[];
          created_at: string;
          created_by: string | null;
          dc: number;
          id: string;
          kind: string;
          mode: string;
          npc_entity_id: string | null;
          prompt: string;
          reason: string | null;
          show_odds: boolean;
          skill_or_ability: string;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          character_ids: string[];
          created_at?: string;
          created_by?: string | null;
          dc: number;
          id?: string;
          kind?: string;
          mode?: string;
          npc_entity_id?: string | null;
          prompt: string;
          reason?: string | null;
          show_odds?: boolean;
          skill_or_ability: string;
          status?: string;
        };
        Update: {
          campaign_id?: string;
          character_ids?: string[];
          created_at?: string;
          created_by?: string | null;
          dc?: number;
          id?: string;
          kind?: string;
          mode?: string;
          npc_entity_id?: string | null;
          prompt?: string;
          reason?: string | null;
          show_odds?: boolean;
          skill_or_ability?: string;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'check_requests_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'check_requests_npc_entity_id_fkey';
            columns: ['npc_entity_id'];
            isOneToOne: false;
            referencedRelation: 'entities';
            referencedColumns: ['id'];
          },
        ];
      };
      combat_actions: {
        Row: {
          action: string;
          actor_user_id: string | null;
          before: Json | null;
          combat_id: string;
          created_at: string;
          key: string;
          result: NonNullable<Json>;
          undo_of: string | null;
          undone: boolean;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_user_id?: string | null;
          before?: Json | null;
          combat_id: string;
          created_at?: string;
          key: string;
          result?: NonNullable<Json>;
          undo_of?: string | null;
          undone?: boolean;
        };
        Update: {
          action?: string;
          actor_user_id?: string | null;
          before?: Json | null;
          combat_id?: string;
          created_at?: string;
          key?: string;
          result?: NonNullable<Json>;
          undo_of?: string | null;
          undone?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: 'combat_actions_combat_id_fkey';
            columns: ['combat_id'];
            isOneToOne: false;
            referencedRelation: 'combats';
            referencedColumns: ['id'];
          },
        ];
      };
      combat_log: {
        Row: {
          actor_user_id: string | null;
          combat_id: string;
          created_at: string;
          id: string;
          kind: string;
          payload: NonNullable<Json>;
          roll_id: string | null;
          seq: number;
          visibility: string;
        };
        ComputedFields: never;
        Insert: {
          actor_user_id?: string | null;
          combat_id: string;
          created_at?: string;
          id?: string;
          kind: string;
          payload?: NonNullable<Json>;
          roll_id?: string | null;
          seq: number;
          visibility: string;
        };
        Update: {
          actor_user_id?: string | null;
          combat_id?: string;
          created_at?: string;
          id?: string;
          kind?: string;
          payload?: NonNullable<Json>;
          roll_id?: string | null;
          seq?: number;
          visibility?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'combat_log_combat_id_fkey';
            columns: ['combat_id'];
            isOneToOne: false;
            referencedRelation: 'combats';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'combat_log_roll_id_fkey';
            columns: ['roll_id'];
            isOneToOne: false;
            referencedRelation: 'rolls';
            referencedColumns: ['id'];
          },
        ];
      };
      combatant_secrets: {
        Row: {
          combatant_id: string;
          notes: string;
          stat_block: Json | null;
        };
        ComputedFields: never;
        Insert: {
          combatant_id: string;
          notes?: string;
          stat_block?: Json | null;
        };
        Update: {
          combatant_id?: string;
          notes?: string;
          stat_block?: Json | null;
        };
        Relationships: [
          {
            foreignKeyName: 'combatant_secrets_combatant_id_fkey';
            columns: ['combatant_id'];
            isOneToOne: true;
            referencedRelation: 'combatants';
            referencedColumns: ['id'];
          },
        ];
      };
      combatants: {
        Row: {
          ac: number;
          character_id: string | null;
          combat_id: string;
          concentration: Json | null;
          conditions: NonNullable<Json>;
          death_saves: Json | null;
          defeated: boolean;
          dex_score: number;
          hidden: boolean;
          hp_current: number;
          hp_max: number;
          hp_temp: number;
          id: string;
          init_bonus: number;
          initiative: number | null;
          initiative_order: number | null;
          kind: string;
          monster_ref: string | null;
          name: string;
          removed: boolean;
          resources: NonNullable<Json>;
          side: string;
          size: string;
          speed: number;
          x: number | null;
          y: number | null;
        };
        ComputedFields: never;
        Insert: {
          ac: number;
          character_id?: string | null;
          combat_id: string;
          concentration?: Json | null;
          conditions?: NonNullable<Json>;
          death_saves?: Json | null;
          defeated?: boolean;
          dex_score?: number;
          hidden?: boolean;
          hp_current: number;
          hp_max: number;
          hp_temp?: number;
          id?: string;
          init_bonus?: number;
          initiative?: number | null;
          initiative_order?: number | null;
          kind: string;
          monster_ref?: string | null;
          name: string;
          removed?: boolean;
          resources?: NonNullable<Json>;
          side: string;
          size?: string;
          speed?: number;
          x?: number | null;
          y?: number | null;
        };
        Update: {
          ac?: number;
          character_id?: string | null;
          combat_id?: string;
          concentration?: Json | null;
          conditions?: NonNullable<Json>;
          death_saves?: Json | null;
          defeated?: boolean;
          dex_score?: number;
          hidden?: boolean;
          hp_current?: number;
          hp_max?: number;
          hp_temp?: number;
          id?: string;
          init_bonus?: number;
          initiative?: number | null;
          initiative_order?: number | null;
          kind?: string;
          monster_ref?: string | null;
          name?: string;
          removed?: boolean;
          resources?: NonNullable<Json>;
          side?: string;
          size?: string;
          speed?: number;
          x?: number | null;
          y?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: 'combatants_character_id_fkey';
            columns: ['character_id'];
            isOneToOne: false;
            referencedRelation: 'characters';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'combatants_combat_id_fkey';
            columns: ['combat_id'];
            isOneToOne: false;
            referencedRelation: 'combats';
            referencedColumns: ['id'];
          },
        ];
      };
      combats: {
        Row: {
          campaign_id: string;
          created_at: string;
          created_by: string | null;
          ended_at: string | null;
          grid: NonNullable<Json>;
          id: string;
          map_id: string | null;
          marks: NonNullable<Json>;
          name: string;
          round: number;
          settings: NonNullable<Json>;
          started_at: string | null;
          status: string;
          turn_index: number;
          turn_order: string[];
          version: number;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          created_at?: string;
          created_by?: string | null;
          ended_at?: string | null;
          grid?: NonNullable<Json>;
          id?: string;
          map_id?: string | null;
          marks?: NonNullable<Json>;
          name: string;
          round?: number;
          settings?: NonNullable<Json>;
          started_at?: string | null;
          status?: string;
          turn_index?: number;
          turn_order?: string[];
          version?: number;
        };
        Update: {
          campaign_id?: string;
          created_at?: string;
          created_by?: string | null;
          ended_at?: string | null;
          grid?: NonNullable<Json>;
          id?: string;
          map_id?: string | null;
          marks?: NonNullable<Json>;
          name?: string;
          round?: number;
          settings?: NonNullable<Json>;
          started_at?: string | null;
          status?: string;
          turn_index?: number;
          turn_order?: string[];
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'combats_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'combats_map_id_fkey';
            columns: ['map_id'];
            isOneToOne: false;
            referencedRelation: 'maps';
            referencedColumns: ['id'];
          },
        ];
      };
      content_discoveries: {
        Row: {
          content_id: string;
          created_at: string;
          group_id: string;
          state: string;
        };
        ComputedFields: never;
        Insert: {
          content_id: string;
          created_at?: string;
          group_id: string;
          state: string;
        };
        Update: {
          content_id?: string;
          created_at?: string;
          group_id?: string;
          state?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'content_discoveries_content_id_fkey';
            columns: ['content_id'];
            isOneToOne: false;
            referencedRelation: 'region_content';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'content_discoveries_group_id_fkey';
            columns: ['group_id'];
            isOneToOne: false;
            referencedRelation: 'party_groups';
            referencedColumns: ['id'];
          },
        ];
      };
      content_links: {
        Row: {
          campaign_id: string;
          id: string;
          source_id: string;
          source_kind: string;
          target_id: string | null;
          target_kind: string | null;
          target_name: string;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          id?: string;
          source_id: string;
          source_kind: string;
          target_id?: string | null;
          target_kind?: string | null;
          target_name: string;
        };
        Update: {
          campaign_id?: string;
          id?: string;
          source_id?: string;
          source_kind?: string;
          target_id?: string | null;
          target_kind?: string | null;
          target_name?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'content_links_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
        ];
      };
      custom_content: {
        Row: {
          campaign_id: string;
          created_at: string;
          created_by: string | null;
          definition: NonNullable<Json>;
          id: string;
          kind: string;
          name: string;
          parent_ref: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          created_at?: string;
          created_by?: string | null;
          definition?: NonNullable<Json>;
          id?: string;
          kind: string;
          name: string;
          parent_ref?: string | null;
          updated_at?: string;
        };
        Update: {
          campaign_id?: string;
          created_at?: string;
          created_by?: string | null;
          definition?: NonNullable<Json>;
          id?: string;
          kind?: string;
          name?: string;
          parent_ref?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'custom_content_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
        ];
      };
      downtime_activities: {
        Row: {
          id: string;
          campaign_id: string;
          period_id: string;
          character_id: string;
          kind: string;
          title: string;
          description: string;
          days_required: number;
          days_done: number;
          cost: Json;
          status: string;
          skill_check: Json | null;
          outcome: Json | null;
          linked_item_ref: string | null;
          check_request_id: string | null;
          path_step_id: string | null;
          created_by: string | null;
          created_at: string;
          approved_at: string | null;
          completed_at: string | null;
        };
        Insert: {
          id?: string;
          campaign_id: string;
          period_id: string;
          character_id: string;
          kind: string;
          title: string;
          description?: string;
          days_required: number;
          days_done?: number;
          cost?: Json;
          status?: string;
          skill_check?: Json | null;
          outcome?: Json | null;
          linked_item_ref?: string | null;
          check_request_id?: string | null;
          path_step_id?: string | null;
          created_by?: string | null;
          created_at?: string;
          approved_at?: string | null;
          completed_at?: string | null;
        };
        Update: {
          id?: string;
          campaign_id?: string;
          period_id?: string;
          character_id?: string;
          kind?: string;
          title?: string;
          description?: string;
          days_required?: number;
          days_done?: number;
          cost?: Json;
          status?: string;
          skill_check?: Json | null;
          outcome?: Json | null;
          linked_item_ref?: string | null;
          check_request_id?: string | null;
          path_step_id?: string | null;
          created_by?: string | null;
          created_at?: string;
          approved_at?: string | null;
          completed_at?: string | null;
        };
        Relationships: [];
      };
      downtime_periods: {
        Row: {
          id: string;
          campaign_id: string;
          name: string;
          days: number;
          opened_at_seconds: number;
          clock_moved: boolean;
          status: string;
          created_by: string | null;
          created_at: string;
          closed_at: string | null;
        };
        Insert: {
          id?: string;
          campaign_id: string;
          name: string;
          days: number;
          opened_at_seconds: number;
          clock_moved?: boolean;
          status?: string;
          created_by?: string | null;
          created_at?: string;
          closed_at?: string | null;
        };
        Update: {
          id?: string;
          campaign_id?: string;
          name?: string;
          days?: number;
          opened_at_seconds?: number;
          clock_moved?: boolean;
          status?: string;
          created_by?: string | null;
          created_at?: string;
          closed_at?: string | null;
        };
        Relationships: [];
      };
      dialogue_lines: {
        Row: {
          campaign_id: string;
          condition: Json | null;
          created_at: string;
          id: string;
          npc_entity_id: string;
          options: NonNullable<Json>;
          sort_order: number;
          tag: string;
          text: string;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          condition?: Json | null;
          created_at?: string;
          id?: string;
          npc_entity_id: string;
          options?: NonNullable<Json>;
          sort_order?: number;
          tag?: string;
          text: string;
        };
        Update: {
          campaign_id?: string;
          condition?: Json | null;
          created_at?: string;
          id?: string;
          npc_entity_id?: string;
          options?: NonNullable<Json>;
          sort_order?: number;
          tag?: string;
          text?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'dialogue_lines_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'dialogue_lines_npc_entity_id_fkey';
            columns: ['npc_entity_id'];
            isOneToOne: false;
            referencedRelation: 'entities';
            referencedColumns: ['id'];
          },
        ];
      };
      dialogue_log: {
        Row: {
          campaign_id: string;
          group_ids: string[];
          id: string;
          npc_entity_id: string;
          options: NonNullable<Json>;
          said_at: string;
          said_by: string | null;
          text: string;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          group_ids: string[];
          id?: string;
          npc_entity_id: string;
          options?: NonNullable<Json>;
          said_at?: string;
          said_by?: string | null;
          text: string;
        };
        Update: {
          campaign_id?: string;
          group_ids?: string[];
          id?: string;
          npc_entity_id?: string;
          options?: NonNullable<Json>;
          said_at?: string;
          said_by?: string | null;
          text?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'dialogue_log_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'dialogue_log_npc_entity_id_fkey';
            columns: ['npc_entity_id'];
            isOneToOne: false;
            referencedRelation: 'entities';
            referencedColumns: ['id'];
          },
        ];
      };
      discovery_notices: {
        Row: {
          campaign_id: string;
          created_at: string;
          group_id: string;
          id: string;
          text: string;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          created_at?: string;
          group_id: string;
          id?: string;
          text: string;
        };
        Update: {
          campaign_id?: string;
          created_at?: string;
          group_id?: string;
          id?: string;
          text?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'discovery_notices_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'discovery_notices_group_id_fkey';
            columns: ['group_id'];
            isOneToOne: false;
            referencedRelation: 'party_groups';
            referencedColumns: ['id'];
          },
        ];
      };
      effect_secrets: {
        Row: {
          effect_id: string;
          hidden_detail: string;
        };
        ComputedFields: never;
        Insert: {
          effect_id: string;
          hidden_detail?: string;
        };
        Update: {
          effect_id?: string;
          hidden_detail?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'effect_secrets_effect_id_fkey';
            columns: ['effect_id'];
            isOneToOne: true;
            referencedRelation: 'effects';
            referencedColumns: ['id'];
          },
        ];
      };
      effects: {
        Row: {
          character_id: string;
          concentration: boolean;
          created_at: string;
          duration: NonNullable<Json>;
          id: string;
          mode: string;
          name: string;
          source: string;
          stat: string;
          value: number;
        };
        ComputedFields: never;
        Insert: {
          character_id: string;
          concentration?: boolean;
          created_at?: string;
          duration?: NonNullable<Json>;
          id?: string;
          mode: string;
          name: string;
          source?: string;
          stat: string;
          value: number;
        };
        Update: {
          character_id?: string;
          concentration?: boolean;
          created_at?: string;
          duration?: NonNullable<Json>;
          id?: string;
          mode?: string;
          name?: string;
          source?: string;
          stat?: string;
          value?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'effects_character_id_fkey';
            columns: ['character_id'];
            isOneToOne: false;
            referencedRelation: 'characters';
            referencedColumns: ['id'];
          },
        ];
      };
      encounter_rolls: {
        Row: {
          campaign_id: string;
          created_at: string;
          game_seconds: number;
          hour: number;
          id: string;
          is_day: boolean;
          region_id: string;
          region_name: string;
          results: NonNullable<Json>;
          rolled_by: string;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          created_at?: string;
          game_seconds: number;
          hour: number;
          id?: string;
          is_day: boolean;
          region_id: string;
          region_name: string;
          results: NonNullable<Json>;
          rolled_by: string;
        };
        Update: {
          campaign_id?: string;
          created_at?: string;
          game_seconds?: number;
          hour?: number;
          id?: string;
          is_day?: boolean;
          region_id?: string;
          region_name?: string;
          results?: NonNullable<Json>;
          rolled_by?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'encounter_rolls_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
        ];
      };
      entities: {
        Row: {
          campaign_id: string;
          created_at: string;
          folder_id: string | null;
          id: string;
          name: string;
          sort_order: number;
          tags: string[];
          type: Database['public']['Enums']['entity_type'];
          updated_at: string;
          visible_to_players: boolean;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          created_at?: string;
          folder_id?: string | null;
          id?: string;
          name: string;
          sort_order?: number;
          tags?: string[];
          type: Database['public']['Enums']['entity_type'];
          updated_at?: string;
          visible_to_players?: boolean;
        };
        Update: {
          campaign_id?: string;
          created_at?: string;
          folder_id?: string | null;
          id?: string;
          name?: string;
          sort_order?: number;
          tags?: string[];
          type?: Database['public']['Enums']['entity_type'];
          updated_at?: string;
          visible_to_players?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: 'entities_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'entities_folder_id_fkey';
            columns: ['folder_id'];
            isOneToOne: false;
            referencedRelation: 'entity_folders';
            referencedColumns: ['id'];
          },
        ];
      };
      entity_folders: {
        Row: {
          campaign_id: string;
          created_at: string;
          id: string;
          name: string;
          parent_id: string | null;
          sort_order: number;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          created_at?: string;
          id?: string;
          name: string;
          parent_id?: string | null;
          sort_order?: number;
        };
        Update: {
          campaign_id?: string;
          created_at?: string;
          id?: string;
          name?: string;
          parent_id?: string | null;
          sort_order?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'entity_folders_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'entity_folders_parent_id_fkey';
            columns: ['parent_id'];
            isOneToOne: false;
            referencedRelation: 'entity_folders';
            referencedColumns: ['id'];
          },
        ];
      };
      entity_links: {
        Row: {
          a_id: string;
          b_id: string;
          campaign_id: string;
          created_at: string;
          hidden: boolean;
          id: string;
          label_ab: string;
          label_ba: string;
        };
        ComputedFields: never;
        Insert: {
          a_id: string;
          b_id: string;
          campaign_id: string;
          created_at?: string;
          hidden?: boolean;
          id?: string;
          label_ab: string;
          label_ba: string;
        };
        Update: {
          a_id?: string;
          b_id?: string;
          campaign_id?: string;
          created_at?: string;
          hidden?: boolean;
          id?: string;
          label_ab?: string;
          label_ba?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'entity_links_a_id_fkey';
            columns: ['a_id'];
            isOneToOne: false;
            referencedRelation: 'entities';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'entity_links_b_id_fkey';
            columns: ['b_id'];
            isOneToOne: false;
            referencedRelation: 'entities';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'entity_links_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
        ];
      };
      entity_page_secrets: {
        Row: {
          body: string;
          entity_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          body?: string;
          entity_id: string;
          updated_at?: string;
        };
        Update: {
          body?: string;
          entity_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'entity_page_secrets_entity_id_fkey';
            columns: ['entity_id'];
            isOneToOne: true;
            referencedRelation: 'entities';
            referencedColumns: ['id'];
          },
        ];
      };
      entity_pages: {
        Row: {
          body: string;
          campaign_id: string;
          entity_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          body?: string;
          campaign_id: string;
          entity_id: string;
          updated_at?: string;
        };
        Update: {
          body?: string;
          campaign_id?: string;
          entity_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'entity_pages_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'entity_pages_entity_id_fkey';
            columns: ['entity_id'];
            isOneToOne: true;
            referencedRelation: 'entities';
            referencedColumns: ['id'];
          },
        ];
      };
      feature_use_log: {
        Row: {
          amount: number;
          campaign_id: string;
          character_id: string;
          created_at: string;
          created_by: string | null;
          details: NonNullable<Json>;
          feature: string;
          id: string;
          kind: string;
          used_after: number;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          campaign_id: string;
          character_id: string;
          created_at?: string;
          created_by?: string | null;
          details?: NonNullable<Json>;
          feature: string;
          id?: string;
          kind: string;
          used_after: number;
        };
        Update: {
          amount?: number;
          campaign_id?: string;
          character_id?: string;
          created_at?: string;
          created_by?: string | null;
          details?: NonNullable<Json>;
          feature?: string;
          id?: string;
          kind?: string;
          used_after?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'feature_use_log_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
        ];
      };
      fog_strokes: {
        Row: {
          created_at: string;
          created_by: string | null;
          group_id: string | null;
          id: string;
          map_id: string;
          mode: string;
          points: NonNullable<Json>;
          radius: number;
          seq: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          group_id?: string | null;
          id?: string;
          map_id: string;
          mode: string;
          points?: NonNullable<Json>;
          radius?: number;
          seq?: never;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          group_id?: string | null;
          id?: string;
          map_id?: string;
          mode?: string;
          points?: NonNullable<Json>;
          radius?: number;
          seq?: never;
        };
        Relationships: [
          {
            foreignKeyName: 'fog_strokes_group_id_fkey';
            columns: ['group_id'];
            isOneToOne: false;
            referencedRelation: 'party_groups';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'fog_strokes_map_id_fkey';
            columns: ['map_id'];
            isOneToOne: false;
            referencedRelation: 'maps';
            referencedColumns: ['id'];
          },
        ];
      };
      folders: {
        Row: {
          campaign_id: string;
          created_at: string;
          id: string;
          name: string;
          parent_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          created_at?: string;
          id?: string;
          name: string;
          parent_id?: string | null;
        };
        Update: {
          campaign_id?: string;
          created_at?: string;
          id?: string;
          name?: string;
          parent_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'folders_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'folders_parent_id_fkey';
            columns: ['parent_id'];
            isOneToOne: false;
            referencedRelation: 'folders';
            referencedColumns: ['id'];
          },
        ];
      };
      game_clock_events: {
        Row: {
          campaign_id: string;
          created_at: string;
          created_by: string | null;
          from_seconds: number;
          id: string;
          reason: string;
          to_seconds: number;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          created_at?: string;
          created_by?: string | null;
          from_seconds: number;
          id?: string;
          reason?: string;
          to_seconds: number;
        };
        Update: {
          campaign_id?: string;
          created_at?: string;
          created_by?: string | null;
          from_seconds?: number;
          id?: string;
          reason?: string;
          to_seconds?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'game_clock_events_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
        ];
      };
      graph_positions: {
        Row: {
          campaign_id: string;
          entity_id: string;
          pinned: boolean;
          updated_at: string;
          x: number;
          y: number;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          entity_id: string;
          pinned?: boolean;
          updated_at?: string;
          x: number;
          y: number;
        };
        Update: {
          campaign_id?: string;
          entity_id?: string;
          pinned?: boolean;
          updated_at?: string;
          x?: number;
          y?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'graph_positions_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'graph_positions_entity_id_fkey';
            columns: ['entity_id'];
            isOneToOne: true;
            referencedRelation: 'entities';
            referencedColumns: ['id'];
          },
        ];
      };
      handout_shares: {
        Row: {
          handout_id: string;
          seen_at: string | null;
          shared_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          handout_id: string;
          seen_at?: string | null;
          shared_at?: string;
          user_id: string;
        };
        Update: {
          handout_id?: string;
          seen_at?: string | null;
          shared_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'handout_shares_handout_id_fkey';
            columns: ['handout_id'];
            isOneToOne: false;
            referencedRelation: 'handouts';
            referencedColumns: ['id'];
          },
        ];
      };
      handouts: {
        Row: {
          body: string | null;
          campaign_id: string;
          created_at: string;
          created_by: string | null;
          id: string;
          image_path: string | null;
          kind: string;
          title: string;
        };
        ComputedFields: never;
        Insert: {
          body?: string | null;
          campaign_id: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          image_path?: string | null;
          kind: string;
          title: string;
        };
        Update: {
          body?: string | null;
          campaign_id?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          image_path?: string | null;
          kind?: string;
          title?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'handouts_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
        ];
      };
      item_secrets: {
        Row: {
          dm_notes: string;
          hidden_effect: string;
          item_id: string;
        };
        ComputedFields: never;
        Insert: {
          dm_notes?: string;
          hidden_effect?: string;
          item_id: string;
        };
        Update: {
          dm_notes?: string;
          hidden_effect?: string;
          item_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'item_secrets_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: true;
            referencedRelation: 'items';
            referencedColumns: ['entity_id'];
          },
        ];
      };
      item_transfers: {
        Row: {
          campaign_id: string;
          created_at: string;
          created_by: string | null;
          from_id: string | null;
          from_name: string;
          from_type: string;
          id: string;
          item_id: string | null;
          item_name: string;
          quantity: number;
          resolved_at: string | null;
          seq: number;
          status: string;
          to_id: string | null;
          to_name: string;
          to_type: string;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          created_at?: string;
          created_by?: string | null;
          from_id?: string | null;
          from_name: string;
          from_type: string;
          id?: string;
          item_id?: string | null;
          item_name: string;
          quantity: number;
          resolved_at?: string | null;
          seq?: never;
          status?: string;
          to_id?: string | null;
          to_name: string;
          to_type: string;
        };
        Update: {
          campaign_id?: string;
          created_at?: string;
          created_by?: string | null;
          from_id?: string | null;
          from_name?: string;
          from_type?: string;
          id?: string;
          item_id?: string | null;
          item_name?: string;
          quantity?: number;
          resolved_at?: string | null;
          seq?: never;
          status?: string;
          to_id?: string | null;
          to_name?: string;
          to_type?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'item_transfers_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'item_transfers_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'items';
            referencedColumns: ['entity_id'];
          },
        ];
      };
      items: {
        Row: {
          attuned: boolean;
          bound: boolean;
          campaign_id: string;
          created_at: string;
          definition: NonNullable<Json>;
          entity_id: string;
          equipped: boolean;
          kind: string;
          owner_id: string | null;
          owner_type: string;
          quantity: number;
          rarity: string | null;
          requires_attunement: boolean;
          srd_ref: string | null;
          value_cp: number;
          weight: number | null;
        };
        ComputedFields: never;
        Insert: {
          attuned?: boolean;
          bound?: boolean;
          campaign_id: string;
          created_at?: string;
          definition?: NonNullable<Json>;
          entity_id: string;
          equipped?: boolean;
          kind: string;
          owner_id?: string | null;
          owner_type: string;
          quantity?: number;
          rarity?: string | null;
          requires_attunement?: boolean;
          srd_ref?: string | null;
          value_cp?: number;
          weight?: number | null;
        };
        Update: {
          attuned?: boolean;
          bound?: boolean;
          campaign_id?: string;
          created_at?: string;
          definition?: NonNullable<Json>;
          entity_id?: string;
          equipped?: boolean;
          kind?: string;
          owner_id?: string | null;
          owner_type?: string;
          quantity?: number;
          rarity?: string | null;
          requires_attunement?: boolean;
          srd_ref?: string | null;
          value_cp?: number;
          weight?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: 'items_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'items_entity_id_fkey';
            columns: ['entity_id'];
            isOneToOne: true;
            referencedRelation: 'entities';
            referencedColumns: ['id'];
          },
        ];
      };
      ledger: {
        Row: {
          amount: NonNullable<Json>;
          campaign_id: string;
          created_at: string;
          created_by: string | null;
          id: string;
          kind: string;
          note: string;
          seq: number;
          source: string;
          target_id: string;
          target_type: string;
        };
        ComputedFields: never;
        Insert: {
          amount: NonNullable<Json>;
          campaign_id: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          kind: string;
          note?: string;
          seq?: never;
          source: string;
          target_id: string;
          target_type: string;
        };
        Update: {
          amount?: NonNullable<Json>;
          campaign_id?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          kind?: string;
          note?: string;
          seq?: never;
          source?: string;
          target_id?: string;
          target_type?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'ledger_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
        ];
      };
      level_up_events: {
        Row: {
          campaign_id: string;
          character_id: string;
          choices: NonNullable<Json>;
          created_at: string;
          created_by: string | null;
          from_level: number;
          hp_gain: number;
          id: string;
          roll_id: string | null;
          to_level: number;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          character_id: string;
          choices: NonNullable<Json>;
          created_at?: string;
          created_by?: string | null;
          from_level: number;
          hp_gain: number;
          id?: string;
          roll_id?: string | null;
          to_level: number;
        };
        Update: {
          campaign_id?: string;
          character_id?: string;
          choices?: NonNullable<Json>;
          created_at?: string;
          created_by?: string | null;
          from_level?: number;
          hp_gain?: number;
          id?: string;
          roll_id?: string | null;
          to_level?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'level_up_events_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
        ];
      };
      links: {
        Row: {
          campaign_id: string;
          created_at: string;
          from_pin_id: string;
          id: string;
          label: string;
          to_pin_id: string;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          created_at?: string;
          from_pin_id: string;
          id?: string;
          label?: string;
          to_pin_id: string;
        };
        Update: {
          campaign_id?: string;
          created_at?: string;
          from_pin_id?: string;
          id?: string;
          label?: string;
          to_pin_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'links_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'links_from_pin_id_fkey';
            columns: ['from_pin_id'];
            isOneToOne: false;
            referencedRelation: 'pins';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'links_to_pin_id_fkey';
            columns: ['to_pin_id'];
            isOneToOne: false;
            referencedRelation: 'pins';
            referencedColumns: ['id'];
          },
        ];
      };
      maps: {
        Row: {
          campaign_id: string;
          created_at: string;
          fog_enabled: boolean;
          fog_mode: string;
          grid_size: number | null;
          ambient_light: string;
          height: number;
          id: string;
          image_path: string;
          name: string;
          north_degrees: number;
          parent_pin_id: string | null;
          parent_region_id: string | null;
          scale_unit: string;
          scale_width: number | null;
          visible_to_players: boolean;
          width: number;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          created_at?: string;
          fog_enabled?: boolean;
          fog_mode?: string;
          grid_size?: number | null;
          ambient_light?: string;
          height: number;
          id?: string;
          image_path: string;
          name: string;
          north_degrees?: number;
          parent_pin_id?: string | null;
          parent_region_id?: string | null;
          scale_unit?: string;
          scale_width?: number | null;
          visible_to_players?: boolean;
          width: number;
        };
        Update: {
          campaign_id?: string;
          created_at?: string;
          fog_enabled?: boolean;
          fog_mode?: string;
          grid_size?: number | null;
          ambient_light?: string;
          height?: number;
          id?: string;
          image_path?: string;
          name?: string;
          north_degrees?: number;
          parent_pin_id?: string | null;
          parent_region_id?: string | null;
          scale_unit?: string;
          scale_width?: number | null;
          visible_to_players?: boolean;
          width?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'maps_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'maps_parent_pin_fk';
            columns: ['parent_pin_id'];
            isOneToOne: false;
            referencedRelation: 'pins';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'maps_parent_region_id_fkey';
            columns: ['parent_region_id'];
            isOneToOne: false;
            referencedRelation: 'regions';
            referencedColumns: ['id'];
          },
        ];
      };
      members: {
        Row: {
          campaign_id: string;
          joined_at: string;
          last_seen_at: string | null;
          role: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          joined_at?: string;
          last_seen_at?: string | null;
          role?: string;
          user_id: string;
        };
        Update: {
          campaign_id?: string;
          joined_at?: string;
          last_seen_at?: string | null;
          role?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'members_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
        ];
      };
      messages: {
        Row: {
          body: string;
          campaign_id: string;
          created_at: string;
          id: string;
          kind: string;
          player_id: string;
          read_at: string | null;
          sender_id: string;
        };
        ComputedFields: never;
        Insert: {
          body: string;
          campaign_id: string;
          created_at?: string;
          id?: string;
          kind?: string;
          player_id: string;
          read_at?: string | null;
          sender_id: string;
        };
        Update: {
          body?: string;
          campaign_id?: string;
          created_at?: string;
          id?: string;
          kind?: string;
          player_id?: string;
          read_at?: string | null;
          sender_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'messages_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
        ];
      };
      npc_profiles: {
        Row: {
          campaign_id: string;
          disposition: string;
          entity_id: string;
          location_pin_id: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          disposition?: string;
          entity_id: string;
          location_pin_id?: string | null;
          updated_at?: string;
        };
        Update: {
          campaign_id?: string;
          disposition?: string;
          entity_id?: string;
          location_pin_id?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'npc_profiles_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'npc_profiles_entity_id_fkey';
            columns: ['entity_id'];
            isOneToOne: true;
            referencedRelation: 'entities';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'npc_profiles_location_pin_id_fkey';
            columns: ['location_pin_id'];
            isOneToOne: false;
            referencedRelation: 'pins';
            referencedColumns: ['id'];
          },
        ];
      };
      page_secrets: {
        Row: {
          body: string;
          page_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          body?: string;
          page_id: string;
          updated_at?: string;
        };
        Update: {
          body?: string;
          page_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'page_secrets_page_id_fkey';
            columns: ['page_id'];
            isOneToOne: true;
            referencedRelation: 'pages';
            referencedColumns: ['id'];
          },
        ];
      };
      pages: {
        Row: {
          attendees: string[];
          body: string;
          campaign_id: string;
          created_at: string;
          entity_id: string | null;
          folder_id: string | null;
          id: string;
          ingame_date: string | null;
          ingame_day: number | null;
          kind: string;
          real_date: string | null;
          session_no: number | null;
          tags: string[];
          title: string;
          updated_at: string;
          visible_to_players: boolean;
        };
        ComputedFields: never;
        Insert: {
          attendees?: string[];
          body?: string;
          campaign_id: string;
          created_at?: string;
          entity_id?: string | null;
          folder_id?: string | null;
          id?: string;
          ingame_date?: string | null;
          ingame_day?: number | null;
          kind?: string;
          real_date?: string | null;
          session_no?: number | null;
          tags?: string[];
          title: string;
          updated_at?: string;
          visible_to_players?: boolean;
        };
        Update: {
          attendees?: string[];
          body?: string;
          campaign_id?: string;
          created_at?: string;
          entity_id?: string | null;
          folder_id?: string | null;
          id?: string;
          ingame_date?: string | null;
          ingame_day?: number | null;
          kind?: string;
          real_date?: string | null;
          session_no?: number | null;
          tags?: string[];
          title?: string;
          updated_at?: string;
          visible_to_players?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: 'pages_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'pages_entity_id_fkey';
            columns: ['entity_id'];
            isOneToOne: false;
            referencedRelation: 'entities';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'pages_folder_id_fkey';
            columns: ['folder_id'];
            isOneToOne: false;
            referencedRelation: 'folders';
            referencedColumns: ['id'];
          },
        ];
      };
      path_requests: {
        Row: {
          id: string;
          campaign_id: string;
          character_id: string;
          goal: Json;
          goal_key: string;
          reason: string;
          status: string;
          decided_by: string | null;
          decided_at: string | null;
          decision_note: string;
          path_id: string | null;
          requested_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          campaign_id: string;
          character_id: string;
          goal: Json;
          goal_key: string;
          reason?: string;
          status?: string;
          decided_by?: string | null;
          decided_at?: string | null;
          decision_note?: string;
          path_id?: string | null;
          requested_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          campaign_id?: string;
          character_id?: string;
          goal?: Json;
          goal_key?: string;
          reason?: string;
          status?: string;
          decided_by?: string | null;
          decided_at?: string | null;
          decision_note?: string;
          path_id?: string | null;
          requested_by?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      paths: {
        Row: {
          id: string;
          campaign_id: string;
          character_id: string;
          name: string;
          goal: Json;
          mode: string;
          requirements: Json;
          reward: Json;
          status: string;
          request_id: string | null;
          reward_result: Json | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
          completed_at: string | null;
          completed_by: string | null;
        };
        Insert: {
          id?: string;
          campaign_id: string;
          character_id: string;
          name: string;
          goal: Json;
          mode?: string;
          requirements?: Json;
          reward: Json;
          status?: string;
          request_id?: string | null;
          reward_result?: Json | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
          completed_at?: string | null;
          completed_by?: string | null;
        };
        Update: {
          id?: string;
          campaign_id?: string;
          character_id?: string;
          name?: string;
          goal?: Json;
          mode?: string;
          requirements?: Json;
          reward?: Json;
          status?: string;
          request_id?: string | null;
          reward_result?: Json | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
          completed_at?: string | null;
          completed_by?: string | null;
        };
        Relationships: [];
      };
      path_steps: {
        Row: {
          id: string;
          path_id: string;
          campaign_id: string;
          position: number;
          kind: string;
          title: string;
          params: Json;
          state: string;
          depends_on: string[];
          optional: boolean;
          check_request_id: string | null;
          result: Json | null;
          done_at: string | null;
          done_by: string | null;
        };
        Insert: {
          id?: string;
          path_id: string;
          campaign_id: string;
          position?: number;
          kind: string;
          title?: string;
          params?: Json;
          state?: string;
          depends_on?: string[];
          optional?: boolean;
          check_request_id?: string | null;
          result?: Json | null;
          done_at?: string | null;
          done_by?: string | null;
        };
        Update: {
          id?: string;
          path_id?: string;
          campaign_id?: string;
          position?: number;
          kind?: string;
          title?: string;
          params?: Json;
          state?: string;
          depends_on?: string[];
          optional?: boolean;
          check_request_id?: string | null;
          result?: Json | null;
          done_at?: string | null;
          done_by?: string | null;
        };
        Relationships: [];
      };
      path_audit: {
        Row: {
          id: number;
          campaign_id: string;
          path_id: string | null;
          request_id: string | null;
          character_id: string;
          actor: string | null;
          action: string;
          details: Json;
          at: string;
        };
        Insert: {
          id?: number;
          campaign_id: string;
          path_id?: string | null;
          request_id?: string | null;
          character_id: string;
          actor?: string | null;
          action: string;
          details?: Json;
          at?: string;
        };
        Update: {
          id?: number;
          campaign_id?: string;
          path_id?: string | null;
          request_id?: string | null;
          character_id?: string;
          actor?: string | null;
          action?: string;
          details?: Json;
          at?: string;
        };
        Relationships: [];
      };
      path_templates: {
        Row: {
          id: string;
          campaign_id: string;
          name: string;
          definition: Json;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          campaign_id: string;
          name: string;
          definition: Json;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          campaign_id?: string;
          name?: string;
          definition?: Json;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      injuries: {
        Row: {
          id: string;
          campaign_id: string;
          character_id: string;
          name: string;
          body_part: string;
          context: string;
          consequences: Json;
          cures: Json;
          status: string;
          cured_by_cure: string | null;
          cured_at: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      injury_cure_offers: {
        Row: {
          id: string;
          campaign_id: string;
          injury_id: string;
          cure_id: string;
          source_kind: string;
          source_id: string;
          message: string;
          status: string;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      injury_notices: {
        Row: { id: string; campaign_id: string; character_id: string; message: string; created_at: string };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      travel_routes: {
        Row: {
          id: string;
          campaign_id: string;
          map_id: string;
          group_id: string | null;
          name: string;
          points: Json;
          pace: string;
          hours_per_day: number;
          status: string;
          day_index: number;
          share_route: boolean;
          created_by: string;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      map_lights: {
        Row: {
          id: string;
          campaign_id: string;
          map_id: string;
          x: number;
          y: number;
          bright_ft: number;
          dim_ft: number;
          label: string;
          color: string;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          campaign_id: string;
          map_id: string;
          x: number;
          y: number;
          bright_ft: number;
          dim_ft: number;
          label: string;
          color?: string;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          campaign_id?: string;
          map_id?: string;
          x?: number;
          y?: number;
          bright_ft?: number;
          dim_ft?: number;
          label?: string;
          color?: string;
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      traps: {
        Row: {
          id: string;
          campaign_id: string;
          map_id: string;
          name: string;
          shape: string;
          x: number;
          y: number;
          radius: number;
          points: Json;
          detect: Json;
          trigger: string;
          state: string;
          disarm: Json | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          campaign_id?: string;
          map_id: string;
          name: string;
          shape?: string;
          x: number;
          y: number;
          radius?: number;
          points?: Json;
          detect: Json;
          trigger?: string;
          state?: string;
          disarm?: Json | null;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          campaign_id?: string;
          map_id?: string;
          name?: string;
          shape?: string;
          x?: number;
          y?: number;
          radius?: number;
          points?: Json;
          detect?: Json;
          trigger?: string;
          state?: string;
          disarm?: Json | null;
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      table_music: {
        Row: {
          campaign_id: string;
          video_id: string | null;
          playlist_id: string | null;
          playlist_index: number;
          label: string | null;
          playing: boolean;
          position: number;
          updated_at: string;
          updated_by: string;
        };
        Insert: {
          campaign_id: string;
          video_id?: string | null;
          playlist_id?: string | null;
          playlist_index?: number;
          label?: string | null;
          playing?: boolean;
          position?: number;
          updated_at?: string;
          updated_by: string;
        };
        Update: {
          campaign_id?: string;
          video_id?: string | null;
          playlist_id?: string | null;
          playlist_index?: number;
          label?: string | null;
          playing?: boolean;
          position?: number;
          updated_at?: string;
          updated_by?: string;
        };
        Relationships: [];
      };
      trap_secrets: {
        Row: {
          trap_id: string;
          campaign_id: string;
          effect: Json;
          notes: string;
        };
        Insert: {
          trap_id: string;
          campaign_id?: string;
          effect: Json;
          notes?: string;
        };
        Update: {
          trap_id?: string;
          campaign_id?: string;
          effect?: Json;
          notes?: string;
        };
        Relationships: [];
      };
      trap_detections: {
        Row: {
          trap_id: string;
          group_id: string;
          how: string;
          at: string;
        };
        Insert: {
          trap_id: string;
          group_id: string;
          how: string;
          at?: string;
        };
        Update: {
          trap_id?: string;
          group_id?: string;
          how?: string;
          at?: string;
        };
        Relationships: [];
      };
      trap_prompts: {
        Row: {
          id: string;
          campaign_id: string;
          trap_id: string;
          kind: string;
          group_id: string | null;
          character_ids: string[];
          reason: string;
          status: string;
          created_at: string;
          closed_at: string | null;
        };
        Insert: {
          id?: string;
          campaign_id: string;
          trap_id: string;
          kind: string;
          group_id?: string | null;
          character_ids?: string[];
          reason: string;
          status?: string;
          created_at?: string;
          closed_at?: string | null;
        };
        Update: {
          id?: string;
          campaign_id?: string;
          trap_id?: string;
          kind?: string;
          group_id?: string | null;
          character_ids?: string[];
          reason?: string;
          status?: string;
          created_at?: string;
          closed_at?: string | null;
        };
        Relationships: [];
      };
      trap_log: {
        Row: {
          id: number;
          campaign_id: string;
          trap_id: string;
          trap_name: string;
          event: string;
          character_id: string | null;
          details: Json;
          actor: string | null;
          at: string;
        };
        Insert: {
          id?: number;
          campaign_id: string;
          trap_id: string;
          trap_name: string;
          event: string;
          character_id?: string | null;
          details?: Json;
          actor?: string | null;
          at?: string;
        };
        Update: {
          id?: number;
          campaign_id?: string;
          trap_id?: string;
          trap_name?: string;
          event?: string;
          character_id?: string | null;
          details?: Json;
          actor?: string | null;
          at?: string;
        };
        Relationships: [];
      };
      hazard_log: {
        Row: {
          id: number;
          campaign_id: string;
          character_id: string;
          character_name: string;
          hazard: string;
          damage: number;
          hp_before: number;
          hp_after: number;
          exhaustion_before: number;
          exhaustion_after: number;
          conditions_added: string[];
          details: Json;
          actor: string | null;
          at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      travel_route_days: {
        Row: {
          id: string;
          route_id: string;
          campaign_id: string;
          day_index: number;
          from_mile: number;
          to_mile: number;
          clock_from: number;
          clock_to: number;
          results: Json;
          created_by: string;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      path_events: {
        Row: {
          at: string;
          campaign_id: string;
          character_id: string;
          id: number;
          keys: string[];
          kind: string;
          source: string;
          source_id: string;
          text: string;
          value: number | null;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      path_notices: {
        Row: {
          id: string;
          campaign_id: string;
          character_id: string;
          path_id: string | null;
          kind: string;
          message: string;
          created_at: string;
          seen_at: string | null;
        };
        Insert: {
          id?: string;
          campaign_id: string;
          character_id: string;
          path_id?: string | null;
          kind: string;
          message: string;
          created_at?: string;
          seen_at?: string | null;
        };
        Update: {
          id?: string;
          campaign_id?: string;
          character_id?: string;
          path_id?: string | null;
          kind?: string;
          message?: string;
          created_at?: string;
          seen_at?: string | null;
        };
        Relationships: [];
      };
      parties: {
        Row: {
          campaign_id: string;
          entity_id: string;
          is_official: boolean;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          entity_id: string;
          is_official?: boolean;
        };
        Update: {
          campaign_id?: string;
          entity_id?: string;
          is_official?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: 'parties_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'parties_entity_id_fkey';
            columns: ['entity_id'];
            isOneToOne: true;
            referencedRelation: 'entities';
            referencedColumns: ['id'];
          },
        ];
      };
      party_group_members: {
        Row: {
          campaign_id: string;
          character_id: string;
          group_id: string;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          character_id: string;
          group_id: string;
        };
        Update: {
          campaign_id?: string;
          character_id?: string;
          group_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'party_group_members_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'party_group_members_character_id_fkey';
            columns: ['character_id'];
            isOneToOne: false;
            referencedRelation: 'characters';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'party_group_members_group_id_fkey';
            columns: ['group_id'];
            isOneToOne: false;
            referencedRelation: 'party_groups';
            referencedColumns: ['id'];
          },
        ];
      };
      party_groups: {
        Row: {
          campaign_id: string;
          color: string;
          created_at: string;
          id: string;
          map_id: string | null;
          name: string;
          region_id: string | null;
          x: number | null;
          y: number | null;
          group_member_count: number | null;
        };
        ComputedFields: 'group_member_count';
        Insert: {
          campaign_id: string;
          color?: string;
          created_at?: string;
          id?: string;
          map_id?: string | null;
          name: string;
          region_id?: string | null;
          x?: number | null;
          y?: number | null;
        };
        Update: {
          campaign_id?: string;
          color?: string;
          created_at?: string;
          id?: string;
          map_id?: string | null;
          name?: string;
          region_id?: string | null;
          x?: number | null;
          y?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: 'party_groups_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'party_groups_map_id_fkey';
            columns: ['map_id'];
            isOneToOne: false;
            referencedRelation: 'maps';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'party_groups_region_id_fkey';
            columns: ['region_id'];
            isOneToOne: false;
            referencedRelation: 'regions';
            referencedColumns: ['id'];
          },
        ];
      };
      party_members: {
        Row: {
          character_id: string;
          joined_at: string;
          party_id: string;
        };
        ComputedFields: never;
        Insert: {
          character_id: string;
          joined_at?: string;
          party_id: string;
        };
        Update: {
          character_id?: string;
          joined_at?: string;
          party_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'party_members_character_id_fkey';
            columns: ['character_id'];
            isOneToOne: false;
            referencedRelation: 'characters';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'party_members_party_id_fkey';
            columns: ['party_id'];
            isOneToOne: false;
            referencedRelation: 'parties';
            referencedColumns: ['entity_id'];
          },
        ];
      };
      pin_secrets: {
        Row: {
          dm_notes: string;
          pin_id: string;
        };
        ComputedFields: never;
        Insert: {
          dm_notes?: string;
          pin_id: string;
        };
        Update: {
          dm_notes?: string;
          pin_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'pin_secrets_pin_id_fkey';
            columns: ['pin_id'];
            isOneToOne: true;
            referencedRelation: 'pins';
            referencedColumns: ['id'];
          },
        ];
      };
      ping_mutes: {
        Row: {
          campaign_id: string;
          muted_by: string | null;
          muted_until: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          muted_by?: string | null;
          muted_until?: string;
          user_id: string;
        };
        Update: {
          campaign_id?: string;
          muted_by?: string | null;
          muted_until?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'ping_mutes_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
        ];
      };
      pins: {
        Row: {
          color: string;
          created_at: string;
          description: string;
          entity_id: string | null;
          history: string;
          icon: string;
          id: string;
          map_id: string;
          music_url: string | null;
          size: number;
          tags: string[];
          title: string;
          traits: string[];
          type: string;
          visible_to_players: boolean;
          x: number;
          y: number;
        };
        ComputedFields: never;
        Insert: {
          color?: string;
          created_at?: string;
          description?: string;
          entity_id?: string | null;
          history?: string;
          icon?: string;
          id?: string;
          map_id: string;
          music_url?: string | null;
          size?: number;
          tags?: string[];
          title: string;
          traits?: string[];
          type?: string;
          visible_to_players?: boolean;
          x: number;
          y: number;
        };
        Update: {
          color?: string;
          created_at?: string;
          description?: string;
          entity_id?: string | null;
          history?: string;
          icon?: string;
          id?: string;
          map_id?: string;
          music_url?: string | null;
          size?: number;
          tags?: string[];
          title?: string;
          traits?: string[];
          type?: string;
          visible_to_players?: boolean;
          x?: number;
          y?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'pins_entity_id_fkey';
            columns: ['entity_id'];
            isOneToOne: false;
            referencedRelation: 'entities';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'pins_map_id_fkey';
            columns: ['map_id'];
            isOneToOne: false;
            referencedRelation: 'maps';
            referencedColumns: ['id'];
          },
        ];
      };
      player_notes: {
        Row: {
          body: string;
          campaign_id: string;
          created_at: string;
          id: string;
          message_id: string | null;
          source: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          body: string;
          campaign_id: string;
          created_at?: string;
          id?: string;
          message_id?: string | null;
          source?: string;
          user_id: string;
        };
        Update: {
          body?: string;
          campaign_id?: string;
          created_at?: string;
          id?: string;
          message_id?: string | null;
          source?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'player_notes_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'player_notes_message_id_fkey';
            columns: ['message_id'];
            isOneToOne: false;
            referencedRelation: 'messages';
            referencedColumns: ['id'];
          },
        ];
      };
      profiles: {
        Row: {
          avatar_url: string | null;
          created_at: string;
          discord_id: string | null;
          display_name: string | null;
          id: string;
        };
        ComputedFields: never;
        Insert: {
          avatar_url?: string | null;
          created_at?: string;
          discord_id?: string | null;
          display_name?: string | null;
          id: string;
        };
        Update: {
          avatar_url?: string | null;
          created_at?: string;
          discord_id?: string | null;
          display_name?: string | null;
          id?: string;
        };
        Relationships: [];
      };
      region_content: {
        Row: {
          created_at: string;
          details: NonNullable<Json>;
          discovery_dc: number | null;
          discovery_skill: string;
          entity_id: string | null;
          hint_text: string | null;
          id: string;
          kind: string;
          monster_ref: string | null;
          name: string;
          region_id: string;
          sort_order: number;
          spawn_rule: NonNullable<Json>;
          state: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          details?: NonNullable<Json>;
          discovery_dc?: number | null;
          discovery_skill?: string;
          entity_id?: string | null;
          hint_text?: string | null;
          id?: string;
          kind: string;
          monster_ref?: string | null;
          name: string;
          region_id: string;
          sort_order?: number;
          spawn_rule?: NonNullable<Json>;
          state?: string;
        };
        Update: {
          created_at?: string;
          details?: NonNullable<Json>;
          discovery_dc?: number | null;
          discovery_skill?: string;
          entity_id?: string | null;
          hint_text?: string | null;
          id?: string;
          kind?: string;
          monster_ref?: string | null;
          name?: string;
          region_id?: string;
          sort_order?: number;
          spawn_rule?: NonNullable<Json>;
          state?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'region_content_entity_id_fkey';
            columns: ['entity_id'];
            isOneToOne: false;
            referencedRelation: 'entities';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'region_content_region_id_fkey';
            columns: ['region_id'];
            isOneToOne: false;
            referencedRelation: 'regions';
            referencedColumns: ['id'];
          },
        ];
      };
      region_content_secrets: {
        Row: {
          content_id: string;
          dm_notes: string;
        };
        ComputedFields: never;
        Insert: {
          content_id: string;
          dm_notes?: string;
        };
        Update: {
          content_id?: string;
          dm_notes?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'region_content_secrets_content_id_fkey';
            columns: ['content_id'];
            isOneToOne: true;
            referencedRelation: 'region_content';
            referencedColumns: ['id'];
          },
        ];
      };
      region_searches: {
        Row: {
          campaign_id: string;
          character_id: string;
          created_at: string;
          found: number;
          group_id: string;
          id: string;
          region_id: string;
          roll_id: string;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          character_id: string;
          created_at?: string;
          found: number;
          group_id: string;
          id?: string;
          region_id: string;
          roll_id: string;
        };
        Update: {
          campaign_id?: string;
          character_id?: string;
          created_at?: string;
          found?: number;
          group_id?: string;
          id?: string;
          region_id?: string;
          roll_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'region_searches_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
        ];
      };
      regions: {
        Row: {
          created_at: string;
          cx: number;
          cy: number;
          description: string;
          id: string;
          map_id: string;
          name: string;
          radius: number;
          shape: string;
          terrain: string;
          visible_to_players: boolean;
          weather: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          cx: number;
          cy: number;
          description?: string;
          id?: string;
          map_id: string;
          name: string;
          radius: number;
          shape?: string;
          terrain?: string;
          visible_to_players?: boolean;
          weather?: string;
        };
        Update: {
          created_at?: string;
          cx?: number;
          cy?: number;
          description?: string;
          id?: string;
          map_id?: string;
          name?: string;
          radius?: number;
          shape?: string;
          terrain?: string;
          visible_to_players?: boolean;
          weather?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'regions_map_id_fkey';
            columns: ['map_id'];
            isOneToOne: false;
            referencedRelation: 'maps';
            referencedColumns: ['id'];
          },
        ];
      };
      rest_events: {
        Row: {
          campaign_id: string;
          character_id: string;
          created_at: string;
          created_by: string | null;
          details: NonNullable<Json>;
          id: string;
          kind: string;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          character_id: string;
          created_at?: string;
          created_by?: string | null;
          details?: NonNullable<Json>;
          id?: string;
          kind: string;
        };
        Update: {
          campaign_id?: string;
          character_id?: string;
          created_at?: string;
          created_by?: string | null;
          details?: NonNullable<Json>;
          id?: string;
          kind?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'rest_events_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
        ];
      };
      rest_log: {
        Row: {
          campaign_id: string;
          character_ids: string[];
          clock_advanced_seconds: number;
          clock_moved: boolean;
          created_at: string;
          created_by: string | null;
          encounter: Json | null;
          ended_at_seconds: number;
          group_id: string | null;
          group_name: string | null;
          id: string;
          interrupted: boolean;
          kind: string;
          request_id: string | null;
          results: NonNullable<Json>;
          started_at_seconds: number;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          character_ids: string[];
          clock_advanced_seconds?: number;
          clock_moved: boolean;
          created_at?: string;
          created_by?: string | null;
          encounter?: Json | null;
          ended_at_seconds: number;
          group_id?: string | null;
          group_name?: string | null;
          id?: string;
          interrupted?: boolean;
          kind: string;
          request_id?: string | null;
          results: NonNullable<Json>;
          started_at_seconds: number;
        };
        Update: {
          campaign_id?: string;
          character_ids?: string[];
          clock_advanced_seconds?: number;
          clock_moved?: boolean;
          created_at?: string;
          created_by?: string | null;
          encounter?: Json | null;
          ended_at_seconds?: number;
          group_id?: string | null;
          group_name?: string | null;
          id?: string;
          interrupted?: boolean;
          kind?: string;
          request_id?: string | null;
          results?: NonNullable<Json>;
          started_at_seconds?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'rest_log_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
        ];
      };
      rest_requests: {
        Row: {
          campaign_id: string;
          character_id: string | null;
          created_at: string;
          due_at: string | null;
          group_id: string | null;
          hit_dice_choices: NonNullable<Json>;
          id: string;
          kind: string;
          members: string[];
          move_clock: boolean;
          note: string;
          requested_by: string;
          resolved_at: string | null;
          started_at_seconds: number | null;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          character_id?: string | null;
          created_at?: string;
          due_at?: string | null;
          group_id?: string | null;
          hit_dice_choices?: NonNullable<Json>;
          id?: string;
          kind: string;
          members?: string[];
          move_clock?: boolean;
          note?: string;
          requested_by: string;
          resolved_at?: string | null;
          started_at_seconds?: number | null;
          status?: string;
        };
        Update: {
          campaign_id?: string;
          character_id?: string | null;
          created_at?: string;
          due_at?: string | null;
          group_id?: string | null;
          hit_dice_choices?: NonNullable<Json>;
          id?: string;
          kind?: string;
          members?: string[];
          move_clock?: boolean;
          note?: string;
          requested_by?: string;
          resolved_at?: string | null;
          started_at_seconds?: number | null;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'rest_requests_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'rest_requests_character_id_fkey';
            columns: ['character_id'];
            isOneToOne: false;
            referencedRelation: 'characters';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'rest_requests_group_id_fkey';
            columns: ['group_id'];
            isOneToOne: false;
            referencedRelation: 'party_groups';
            referencedColumns: ['id'];
          },
        ];
      };
      rolls: {
        Row: {
          bonus: number;
          bonus_breakdown: Json | null;
          campaign_id: string;
          character_id: string | null;
          created_at: string;
          crit: boolean;
          dice: number[];
          fumble: boolean;
          hidden: boolean;
          id: string;
          kept: number;
          kind: string;
          label: string;
          mode: string;
          rolled_by: string;
          success: boolean | null;
          target: number | null;
          total: number;
        };
        ComputedFields: never;
        Insert: {
          bonus: number;
          bonus_breakdown?: Json | null;
          campaign_id: string;
          character_id?: string | null;
          created_at?: string;
          crit?: boolean;
          dice: number[];
          fumble?: boolean;
          hidden?: boolean;
          id?: string;
          kept: number;
          kind: string;
          label: string;
          mode: string;
          rolled_by?: string;
          success?: boolean | null;
          target?: number | null;
          total: number;
        };
        Update: {
          bonus?: number;
          bonus_breakdown?: Json | null;
          campaign_id?: string;
          character_id?: string | null;
          created_at?: string;
          crit?: boolean;
          dice?: number[];
          fumble?: boolean;
          hidden?: boolean;
          id?: string;
          kept?: number;
          kind?: string;
          label?: string;
          mode?: string;
          rolled_by?: string;
          success?: boolean | null;
          target?: number | null;
          total?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'rolls_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'rolls_character_fk';
            columns: ['character_id'];
            isOneToOne: false;
            referencedRelation: 'characters';
            referencedColumns: ['id'];
          },
        ];
      };
      safety_events: {
        Row: {
          anonymous: boolean;
          campaign_id: string;
          created_at: string;
          id: string;
          kind: string;
          seq: number;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          anonymous?: boolean;
          campaign_id: string;
          created_at?: string;
          id?: string;
          kind: string;
          seq?: never;
          user_id?: string | null;
        };
        Update: {
          anonymous?: boolean;
          campaign_id?: string;
          created_at?: string;
          id?: string;
          kind?: string;
          seq?: never;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'safety_events_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
        ];
      };
      safety_rate: {
        Row: {
          campaign_id: string;
          last_request_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          last_request_at: string;
          user_id: string;
        };
        Update: {
          campaign_id?: string;
          last_request_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'safety_rate_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
        ];
      };
      settings_log: {
        Row: {
          campaign_id: string;
          created_at: string;
          id: number;
          key: string;
          new_value: Json | null;
          old_value: Json | null;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          created_at?: string;
          id?: never;
          key: string;
          new_value?: Json | null;
          old_value?: Json | null;
          user_id?: string | null;
        };
        Update: {
          campaign_id?: string;
          created_at?: string;
          id?: never;
          key?: string;
          new_value?: Json | null;
          old_value?: Json | null;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'settings_log_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
        ];
      };
      spawn_pins: {
        Row: {
          content_id: string | null;
          created_at: string;
          id: string;
          kind: string;
          label: string;
          map_id: string;
          x: number;
          y: number;
        };
        ComputedFields: never;
        Insert: {
          content_id?: string | null;
          created_at?: string;
          id?: string;
          kind?: string;
          label?: string;
          map_id: string;
          x: number;
          y: number;
        };
        Update: {
          content_id?: string | null;
          created_at?: string;
          id?: string;
          kind?: string;
          label?: string;
          map_id?: string;
          x?: number;
          y?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'spawn_pins_content_id_fkey';
            columns: ['content_id'];
            isOneToOne: false;
            referencedRelation: 'region_content';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'spawn_pins_map_id_fkey';
            columns: ['map_id'];
            isOneToOne: false;
            referencedRelation: 'maps';
            referencedColumns: ['id'];
          },
        ];
      };
      spell_casts: {
        Row: {
          campaign_id: string;
          character_id: string;
          concentration: boolean;
          created_at: string;
          created_by: string | null;
          ended_concentration: string | null;
          id: string;
          ritual: boolean;
          seq: number;
          slot_level: number | null;
          spell: string;
          spell_level: number;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          character_id: string;
          concentration?: boolean;
          created_at?: string;
          created_by?: string | null;
          ended_concentration?: string | null;
          id?: string;
          ritual?: boolean;
          seq?: never;
          slot_level?: number | null;
          spell: string;
          spell_level: number;
        };
        Update: {
          campaign_id?: string;
          character_id?: string;
          concentration?: boolean;
          created_at?: string;
          created_by?: string | null;
          ended_concentration?: string | null;
          id?: string;
          ritual?: boolean;
          seq?: never;
          slot_level?: number | null;
          spell?: string;
          spell_level?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'spell_casts_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
        ];
      };
      srd_armor: {
        Row: {
          category: string;
          data: NonNullable<Json>;
          id: string;
          name: string;
          source: string;
        };
        ComputedFields: never;
        Insert: {
          category: string;
          data: NonNullable<Json>;
          id: string;
          name: string;
          source: string;
        };
        Update: {
          category?: string;
          data?: NonNullable<Json>;
          id?: string;
          name?: string;
          source?: string;
        };
        Relationships: [];
      };
      srd_backgrounds: {
        Row: {
          data: NonNullable<Json>;
          id: string;
          name: string;
          source: string;
        };
        ComputedFields: never;
        Insert: {
          data: NonNullable<Json>;
          id: string;
          name: string;
          source: string;
        };
        Update: {
          data?: NonNullable<Json>;
          id?: string;
          name?: string;
          source?: string;
        };
        Relationships: [];
      };
      srd_classes: {
        Row: {
          data: NonNullable<Json>;
          id: string;
          name: string;
          source: string;
        };
        ComputedFields: never;
        Insert: {
          data: NonNullable<Json>;
          id: string;
          name: string;
          source: string;
        };
        Update: {
          data?: NonNullable<Json>;
          id?: string;
          name?: string;
          source?: string;
        };
        Relationships: [];
      };
      srd_monsters: {
        Row: {
          challenge_value: number;
          creature_type: string;
          data: NonNullable<Json>;
          id: string;
          name: string;
          source: string;
        };
        ComputedFields: never;
        Insert: {
          challenge_value: number;
          creature_type: string;
          data: NonNullable<Json>;
          id: string;
          name: string;
          source: string;
        };
        Update: {
          challenge_value?: number;
          creature_type?: string;
          data?: NonNullable<Json>;
          id?: string;
          name?: string;
          source?: string;
        };
        Relationships: [];
      };
      srd_resources: {
        Row: {
          class_name: string;
          data: NonNullable<Json>;
          id: string;
          name: string;
          source: string;
        };
        ComputedFields: never;
        Insert: {
          class_name: string;
          data: NonNullable<Json>;
          id: string;
          name: string;
          source: string;
        };
        Update: {
          class_name?: string;
          data?: NonNullable<Json>;
          id?: string;
          name?: string;
          source?: string;
        };
        Relationships: [];
      };
      srd_species: {
        Row: {
          data: NonNullable<Json>;
          id: string;
          name: string;
          source: string;
        };
        ComputedFields: never;
        Insert: {
          data: NonNullable<Json>;
          id: string;
          name: string;
          source: string;
        };
        Update: {
          data?: NonNullable<Json>;
          id?: string;
          name?: string;
          source?: string;
        };
        Relationships: [];
      };
      srd_spells: {
        Row: {
          data: NonNullable<Json>;
          id: string;
          level: number;
          name: string;
          source: string;
        };
        ComputedFields: never;
        Insert: {
          data: NonNullable<Json>;
          id: string;
          level: number;
          name: string;
          source: string;
        };
        Update: {
          data?: NonNullable<Json>;
          id?: string;
          level?: number;
          name?: string;
          source?: string;
        };
        Relationships: [];
      };
      srd_weapons: {
        Row: {
          category: string;
          data: NonNullable<Json>;
          id: string;
          kind: string;
          name: string;
          source: string;
        };
        ComputedFields: never;
        Insert: {
          category: string;
          data: NonNullable<Json>;
          id: string;
          kind: string;
          name: string;
          source: string;
        };
        Update: {
          category?: string;
          data?: NonNullable<Json>;
          id?: string;
          kind?: string;
          name?: string;
          source?: string;
        };
        Relationships: [];
      };
      wallets: {
        Row: {
          campaign_id: string;
          cp: number;
          gp: number;
          id: string;
          owner_id: string;
          owner_type: string;
          pp: number;
          sp: number;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          cp?: number;
          gp?: number;
          id?: string;
          owner_id: string;
          owner_type: string;
          pp?: number;
          sp?: number;
        };
        Update: {
          campaign_id?: string;
          cp?: number;
          gp?: number;
          id?: string;
          owner_id?: string;
          owner_type?: string;
          pp?: number;
          sp?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'wallets_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
        ];
      };
      weather_days: {
        Row: {
          condition: string;
          day: number;
          note: string;
          overridden: boolean;
          temperature: string;
          wind: string;
          zone_id: string;
        };
        ComputedFields: never;
        Insert: {
          condition: string;
          day: number;
          note?: string;
          overridden?: boolean;
          temperature: string;
          wind: string;
          zone_id: string;
        };
        Update: {
          condition?: string;
          day?: number;
          note?: string;
          overridden?: boolean;
          temperature?: string;
          wind?: string;
          zone_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'weather_days_zone_id_fkey';
            columns: ['zone_id'];
            isOneToOne: false;
            referencedRelation: 'weather_zones';
            referencedColumns: ['id'];
          },
        ];
      };
      weather_zones: {
        Row: {
          campaign_id: string;
          center_x: number;
          center_y: number;
          climate: string;
          color: string;
          created_at: string;
          id: string;
          map_id: string;
          name: string;
          radius: number;
          show_border: boolean;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          center_x: number;
          center_y: number;
          climate: string;
          color?: string;
          created_at?: string;
          id?: string;
          map_id: string;
          name: string;
          radius: number;
          show_border?: boolean;
        };
        Update: {
          campaign_id?: string;
          center_x?: number;
          center_y?: number;
          climate?: string;
          color?: string;
          created_at?: string;
          id?: string;
          map_id?: string;
          name?: string;
          radius?: number;
          show_border?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: 'weather_zones_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'weather_zones_map_id_fkey';
            columns: ['map_id'];
            isOneToOne: false;
            referencedRelation: 'maps';
            referencedColumns: ['id'];
          },
        ];
      };
      world_events: {
        Row: {
          campaign_id: string;
          created_at: string;
          day: number;
          description: string;
          entity_id: string | null;
          id: string;
          title: string;
          visible_to_players: boolean;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          created_at?: string;
          day: number;
          description?: string;
          entity_id?: string | null;
          id?: string;
          title: string;
          visible_to_players?: boolean;
        };
        Update: {
          campaign_id?: string;
          created_at?: string;
          day?: number;
          description?: string;
          entity_id?: string | null;
          id?: string;
          title?: string;
          visible_to_players?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: 'world_events_campaign_id_fkey';
            columns: ['campaign_id'];
            isOneToOne: false;
            referencedRelation: 'campaigns';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'world_events_entity_id_fkey';
            columns: ['entity_id'];
            isOneToOne: false;
            referencedRelation: 'entities';
            referencedColumns: ['id'];
          },
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      accept_transfer: { Args: { p_transfer: string }; Returns: string };
      add_link: {
        Args: { p_a: string; p_b: string; p_hidden?: boolean; p_label_ab: string; p_label_ba: string };
        Returns: {
          a_id: string;
          b_id: string;
          campaign_id: string;
          created_at: string;
          hidden: boolean;
          id: string;
          label_ab: string;
          label_ba: string;
        };
        SetofOptions: {
          from: '*';
          to: 'entity_links';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      adjust_resource: {
        Args: { p_character: string; p_feature: string; p_note?: string; p_used: number };
        Returns: Json;
      };
      advance_clock: { Args: { p_campaign: string; p_reason?: string; p_seconds: number }; Returns: number };
      announce_access: { Args: { p_campaign: string; p_change: string; p_user: string }; Returns: undefined };
      append_to_session: { Args: { p_page: string; p_text: string }; Returns: string };
      apply_effect: {
        Args: {
          p_character: string;
          p_concentration?: boolean;
          p_duration: Json;
          p_hidden_detail?: string;
          p_mode: string;
          p_name: string;
          p_source: string;
          p_stat: string;
          p_value: number;
        };
        Returns: {
          character_id: string;
          concentration: boolean;
          created_at: string;
          duration: NonNullable<Json>;
          id: string;
          mode: string;
          name: string;
          source: string;
          stat: string;
          value: number;
        };
        SetofOptions: {
          from: '*';
          to: 'effects';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      apply_level_up_from_function: {
        Args: {
          p_actor: string;
          p_character: string;
          p_choices: Json;
          p_from: number;
          p_hp_gain: number;
          p_roll?: string;
          p_sheet: Json;
        };
        Returns: {
          campaign_id: string;
          character_id: string;
          choices: NonNullable<Json>;
          created_at: string;
          created_by: string | null;
          from_level: number;
          hp_gain: number;
          id: string;
          roll_id: string | null;
          to_level: number;
        };
        SetofOptions: {
          from: '*';
          to: 'level_up_events';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      assign_character: { Args: { p_character: string; p_group: string }; Returns: undefined };
      attune_item: {
        Args: { p_item: string };
        Returns: {
          attuned: boolean;
          bound: boolean;
          campaign_id: string;
          created_at: string;
          definition: NonNullable<Json>;
          entity_id: string;
          equipped: boolean;
          kind: string;
          owner_id: string | null;
          owner_type: string;
          quantity: number;
          rarity: string | null;
          requires_attunement: boolean;
          srd_ref: string | null;
          value_cp: number;
          weight: number | null;
        };
        SetofOptions: {
          from: '*';
          to: 'items';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      award_coins: {
        Args: { p_coins: Json; p_note?: string; p_source?: string; p_target_id: string; p_target_type: string };
        Returns: undefined;
      };
      award_xp: {
        Args: { p_amount: number; p_note?: string; p_source: string; p_target_id: string; p_target_type: string };
        Returns: undefined;
      };
      body_armor: { Args: { d: Json }; Returns: boolean };
      break_concentration: {
        Args: { p_character: string };
        Returns: {
          campaign_id: string;
          character_id: string;
          concentration: Json | null;
          prepare_open: boolean;
          slots_used: number[];
          updated_at: string;
        };
        SetofOptions: {
          from: '*';
          to: 'character_spell_state';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      campaign_setting_ok: { Args: { p_key: string; p_value: Json }; Returns: boolean };
      can_ping: { Args: { p_campaign: string }; Returns: boolean };
      can_play: { Args: { c: string }; Returns: boolean };
      can_read_handout_image: { Args: { object_name: string }; Returns: boolean };
      can_read_item: { Args: { i: string }; Returns: boolean };
      can_read_map_image: { Args: { object_name: string }; Returns: boolean };
      cancel_transfer: { Args: { p_transfer: string }; Returns: undefined };
      cast_spell: {
        Args: { p_character: string; p_ritual?: boolean; p_slot_level?: number; p_spell: string };
        Returns: {
          campaign_id: string;
          character_id: string;
          concentration: Json | null;
          prepare_open: boolean;
          slots_used: number[];
          updated_at: string;
        };
        SetofOptions: {
          from: '*';
          to: 'character_spell_state';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      character_campaign: { Args: { c: string }; Returns: string };
      check_source: { Args: { p_source: string }; Returns: undefined };
      class_column: { Args: { p_class: string; p_column: string; p_level: number }; Returns: number };
      class_slots: { Args: { p_class: string; p_level: number }; Returns: number[] };
      clear_fog: { Args: { p_group: string; p_map: string; p_mode: string }; Returns: number };
      close_check: { Args: { p_request: string }; Returns: undefined };
      coins_of: {
        Args: { p_coins: Json };
        Returns: {
          cp: number;
          gp: number;
          pp: number;
          sp: number;
        }[];
      };
      combat_campaign: { Args: { c: string }; Returns: string };
      combat_commit: {
        Args: {
          p_action: string;
          p_actor: string;
          p_before?: Json;
          p_campaign: string;
          p_combat: string;
          p_combat_patch?: Json;
          p_combatants?: Json;
          p_create?: Json;
          p_delete?: string[];
          p_expected_version: number;
          p_key: string;
          p_log?: Json;
          p_result?: Json;
          p_secrets?: Json;
          p_undo_of?: string;
        };
        Returns: Json;
      };
      combatant_campaign: { Args: { c: string }; Returns: string };
      content_campaign: { Args: { c: string }; Returns: string };
      content_details_ok: { Args: { d: Json }; Returns: boolean };
      create_character_from_wizard: {
        Args: {
          p_actor: string;
          p_campaign: string;
          p_gp: number;
          p_items: Json;
          p_name: string;
          p_roll?: string;
          p_sheet: Json;
        };
        Returns: string;
      };
      create_entity: {
        Args: {
          p_campaign: string;
          p_folder?: string;
          p_name: string;
          p_type: Database['public']['Enums']['entity_type'];
          p_visible?: boolean;
        };
        Returns: {
          campaign_id: string;
          created_at: string;
          folder_id: string | null;
          id: string;
          name: string;
          sort_order: number;
          tags: string[];
          type: Database['public']['Enums']['entity_type'];
          updated_at: string;
          visible_to_players: boolean;
        };
        SetofOptions: {
          from: '*';
          to: 'entities';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      create_folder: {
        Args: { p_campaign: string; p_name: string; p_parent?: string };
        Returns: {
          campaign_id: string;
          created_at: string;
          id: string;
          name: string;
          parent_id: string | null;
          sort_order: number;
        };
        SetofOptions: {
          from: '*';
          to: 'entity_folders';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      create_group: { Args: { p_campaign: string; p_color?: string; p_name: string }; Returns: string };
      create_item: {
        Args: {
          p_bound?: boolean;
          p_campaign: string;
          p_definition: Json;
          p_kind: string;
          p_name: string;
          p_owner_id: string;
          p_owner_type: string;
          p_quantity?: number;
          p_rarity?: string;
          p_requires_attunement?: boolean;
          p_srd_ref?: string;
          p_value_cp?: number;
          p_weight?: number;
        };
        Returns: {
          attuned: boolean;
          bound: boolean;
          campaign_id: string;
          created_at: string;
          definition: NonNullable<Json>;
          entity_id: string;
          equipped: boolean;
          kind: string;
          owner_id: string | null;
          owner_type: string;
          quantity: number;
          rarity: string | null;
          requires_attunement: boolean;
          srd_ref: string | null;
          value_cp: number;
          weight: number | null;
        };
        SetofOptions: {
          from: '*';
          to: 'items';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      create_official_party: { Args: { c: string }; Returns: string };
      d20: { Args: Record<PropertyKey, never>; Returns: number };
      decline_transfer: { Args: { p_transfer: string }; Returns: undefined };
      delete_campaign: { Args: { p_campaign: string; p_name: string }; Returns: undefined };
      delete_custom_content: { Args: { p_id: string }; Returns: undefined };
      delete_entity: { Args: { p_entity: string }; Returns: undefined };
      delete_folder: { Args: { p_folder: string }; Returns: undefined };
      deleted_campaigns: {
        Args: Record<PropertyKey, never>;
        Returns: {
          deleted_at: string;
          id: string;
          name: string;
          restore_until: string;
        }[];
      };
      deposit_to_party: { Args: { p_character: string; p_coins: Json; p_note?: string }; Returns: undefined };
      details_from_sheet: { Args: { s: Json }; Returns: Json };
      details_ok: { Args: { d: Json }; Returns: boolean };
      dialogue_check_key_valid: { Args: { k: string }; Returns: boolean };
      dialogue_options_valid: { Args: { p: Json }; Returns: boolean };
      downtime_clock_warnings: { Args: { p_campaign: string }; Returns: string[] };
      open_period: {
        Args: { p_acknowledge?: boolean; p_campaign: string; p_days: number; p_move_clock?: boolean; p_name: string };
        Returns: Database['public']['Tables']['downtime_periods']['Row'];
      };
      close_period: { Args: { p_period: string }; Returns: Database['public']['Tables']['downtime_periods']['Row'] };
      propose_activity: {
        Args: {
          p_character: string;
          p_days?: number;
          p_description?: string;
          p_kind: string;
          p_linked_item_ref?: string;
          p_period: string;
          p_title: string;
        };
        Returns: Database['public']['Tables']['downtime_activities']['Row'];
      };
      approve_activity: {
        Args: {
          p_activity: string;
          p_check?: Json;
          p_cost?: Json;
          p_days: number;
          p_description?: string;
          p_title?: string;
        };
        Returns: Database['public']['Tables']['downtime_activities']['Row'];
      };
      edit_activity: {
        Args: { p_activity: string; p_check?: Json; p_days: number; p_description: string; p_title: string };
        Returns: Database['public']['Tables']['downtime_activities']['Row'];
      };
      spend_days: {
        Args: { p_activity: string; p_days: number };
        Returns: Database['public']['Tables']['downtime_activities']['Row'];
      };
      request_activity_check: { Args: { p_activity: string }; Returns: string };
      complete_activity: {
        Args: { p_activity: string; p_effect?: Json; p_item?: Json; p_note?: string };
        Returns: Database['public']['Tables']['downtime_activities']['Row'];
      };
      cancel_activity: {
        Args: { p_activity: string };
        Returns: Database['public']['Tables']['downtime_activities']['Row'];
      };
      get_my_paths: { Args: { p_character: string }; Returns: Json };
      hide_step: { Args: { p_step: string }; Returns: Database['public']['Tables']['path_steps']['Row'] };
      undo_step: { Args: { p_step: string }; Returns: Database['public']['Tables']['path_steps']['Row'] };
      save_path_template: {
        Args: { p_campaign: string; p_name: string; p_definition: Json };
        Returns: Database['public']['Tables']['path_templates']['Row'];
      };
      delete_path_template: { Args: { p_template: string }; Returns: undefined };
      mark_path_notices_seen: { Args: { p_character: string }; Returns: number };
      apply_injury: {
        Args: { p_character: string; p_injury: Json };
        Returns: Database['public']['Tables']['injuries']['Row'];
      };
      cure_injury: {
        Args: { p_injury: string; p_cure?: string; p_offer?: string; p_note?: string };
        Returns: Database['public']['Tables']['injuries']['Row'];
      };
      undo_injury: {
        Args: { p_injury: string; p_note?: string };
        Returns: Database['public']['Tables']['injuries']['Row'];
      };
      save_route: {
        Args: {
          p_route: string | null;
          p_map: string;
          p_name: string;
          p_points: Json;
          p_pace: string;
          p_hours: number;
          p_group?: string | null;
        };
        Returns: string;
      };
      delete_route: { Args: { p_route: string }; Returns: undefined };
      set_route_shared: { Args: { p_route: string; p_shared: boolean }; Returns: undefined };
      start_journey: { Args: { p_route: string; p_group: string }; Returns: undefined };
      stop_table_music: { Args: { p_campaign: string }; Returns: undefined };
      end_journey: { Args: { p_route: string }; Returns: undefined };
      map_miles_per_px: { Args: { m: string }; Returns: number | null };
      dismiss_cure_offer: {
        Args: { p_offer: string };
        Returns: Database['public']['Tables']['injury_cure_offers']['Row'];
      };
      get_my_injuries: { Args: { p_character: string }; Returns: Json };
      get_path_injuries: { Args: { p_path: string }; Returns: Json };
      get_injuries_dm: { Args: { p_campaign: string; p_character?: string }; Returns: Json };
      link_activity_step: {
        Args: { p_activity: string; p_step: string };
        Returns: Database['public']['Tables']['downtime_activities']['Row'];
      };
      get_paths_dm: { Args: { p_campaign: string; p_character?: string }; Returns: Json };
      request_path: {
        Args: { p_character: string; p_goal: Json; p_reason?: string };
        Returns: Database['public']['Tables']['path_requests']['Row'];
      };
      approve_request: {
        Args: { p_request: string; p_path?: Json; p_draft?: boolean };
        Returns: Database['public']['Tables']['paths']['Row'];
      };
      decline_request: {
        Args: { p_request: string; p_note?: string };
        Returns: Database['public']['Tables']['path_requests']['Row'];
      };
      create_path: {
        Args: { p_character: string; p_goal: Json; p_path: Json; p_draft?: boolean };
        Returns: Database['public']['Tables']['paths']['Row'];
      };
      update_path: { Args: { p_path: string; p_changes: Json }; Returns: Database['public']['Tables']['paths']['Row'] };
      reveal_step: { Args: { p_step: string }; Returns: Database['public']['Tables']['path_steps']['Row'] };
      request_step_check: { Args: { p_step: string }; Returns: string };
      complete_step: {
        Args: { p_step: string; p_note?: string; p_override?: boolean };
        Returns: Database['public']['Tables']['path_steps']['Row'];
      };
      complete_path: {
        Args: { p_path: string; p_note?: string };
        Returns: Database['public']['Tables']['paths']['Row'];
      };
      cancel_path: { Args: { p_path: string; p_note?: string }; Returns: Database['public']['Tables']['paths']['Row'] };
      entity_campaign: { Args: { e: string }; Returns: string };
      entity_folder_campaign: { Args: { f: string }; Returns: string };
      entity_visible: { Args: { e: string }; Returns: boolean };
      equip_item: {
        Args: { p_item: string };
        Returns: {
          attuned: boolean;
          bound: boolean;
          campaign_id: string;
          created_at: string;
          definition: NonNullable<Json>;
          entity_id: string;
          equipped: boolean;
          kind: string;
          owner_id: string | null;
          owner_type: string;
          quantity: number;
          rarity: string | null;
          requires_attunement: boolean;
          srd_ref: string | null;
          value_cp: number;
          weight: number | null;
        };
        SetofOptions: {
          from: '*';
          to: 'items';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      evaluate_spawn: { Args: { daytime: boolean; rule: Json }; Returns: number };
      feature_uses_after_short_rest: { Args: { p_character: string; p_used: Json }; Returns: Json };
      feature_uses_for: {
        Args: { p_character: string };
        Returns: {
          campaign_id: string;
          character_id: string;
          updated_at: string;
          used: NonNullable<Json>;
        };
        SetofOptions: {
          from: '*';
          to: 'character_feature_uses';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      feature_uses_max: {
        Args: { p_class: string; p_level: number; p_sheet: Json };
        Returns: {
          max: number;
          name: string;
          pool: boolean;
          recovery: string;
        }[];
      };
      fog_points_valid: { Args: { max_points: number; p: Json }; Returns: boolean };
      folder_campaign: { Args: { object_name: string }; Returns: string };
      force_move_item: {
        Args: { p_item: string; p_quantity?: number; p_to_id: string; p_to_type: string };
        Returns: string;
      };
      free_entity_name: { Args: { base: string; c: string }; Returns: string };
      get_combat_dm: { Args: { p_combat: string }; Returns: Json };
      get_combat_view: { Args: { p_combat: string }; Returns: Json };
      get_here: { Args: { p_character: string }; Returns: Json };
      get_spotlight: {
        Args: { p_campaign: string };
        Returns: {
          group_id: string;
          group_name: string;
          mine: boolean;
          place: string;
          summary: string;
        }[];
      };
      get_traps_for_player: {
        Args: { p_map: string };
        Returns: {
          id: string;
          name: string;
          shape: string;
          x: number;
          y: number;
          radius: number;
          points: Json;
          disarm_check: string | null;
          disarm_tool: string | null;
        }[];
      };
      request_disarm: { Args: { p_trap: string; p_character: string }; Returns: string };
      trigger_trap: { Args: { p_trap: string }; Returns: string };
      resolve_disarm_failure: { Args: { p_prompt: string; p_trigger: boolean }; Returns: string | null };
      dismiss_trap_prompt: { Args: { p_prompt: string }; Returns: undefined };
      reset_trap: { Args: { p_trap: string }; Returns: undefined };
      duplicate_trap: { Args: { p_trap: string }; Returns: string };
      get_table_pause: { Args: { p_campaign: string }; Returns: Json };
      get_table_music: { Args: { p_campaign: string }; Returns: Json };
      give_character: { Args: { p_character: string; p_user: string }; Returns: undefined };
      group_campaign: { Args: { g: string }; Returns: string };
      group_entrance_counts: {
        Args: { p_map: string };
        Returns: {
          entrance_id: string;
          kind: string;
          members: number;
        }[];
      };
      group_member_count: {
        Args: {
          g: Omit<
            Database['public']['Tables']['party_groups']['Row'],
            Database['public']['Tables']['party_groups']['ComputedFields']
          >;
        };
        Returns: number;
      };
      group_players: { Args: { p_campaign: string; p_groups: string[] }; Returns: string[] };
      group_positions_shared: { Args: { c: string }; Returns: boolean };
      handout_campaign: { Args: { h: string }; Returns: string };
      handout_shared_with_me: { Args: { h: string }; Returns: boolean };
      health_band: { Args: { p_hp: number; p_max: number }; Returns: string };
      in_group: { Args: { g: string }; Returns: boolean };
      is_daytime: { Args: { day_end: number; day_start: number; hour: number }; Returns: boolean };
      is_dm: { Args: { c: string }; Returns: boolean };
      is_member: { Args: { c: string }; Returns: boolean };
      is_shield: { Args: { d: Json }; Returns: boolean };
      item_campaign: { Args: { i: string }; Returns: string };
      join_campaign: { Args: { code: string }; Returns: string };
      ledger_note: { Args: { fallback: string }; Returns: string };
      ledger_reason: { Args: { p_note: string; p_source: string }; Returns: undefined };
      ledger_source: { Args: Record<PropertyKey, never>; Returns: string };
      level_from_xp: { Args: { xp: number }; Returns: number };
      link_end_readable: { Args: { p_id: string; p_kind: string }; Returns: boolean };
      link_names: { Args: { body: string }; Returns: string[] };
      link_targets: {
        Args: { p_campaign: string };
        Returns: {
          id: string;
          kind: string;
          map_id: string;
          name: string;
          subtype: string;
        }[];
      };
      list_combats: {
        Args: { p_campaign: string };
        Returns: {
          created_at: string;
          ended_at: string;
          id: string;
          name: string;
          round: number;
          started_at: string;
          status: string;
        }[];
      };
      map_ancestors: {
        Args: { as_player?: boolean; p_map: string };
        Returns: {
          depth: number;
          map_id: string;
          name: string;
          via_id: string;
          via_kind: string;
        }[];
      };
      map_campaign: { Args: { m: string }; Returns: string };
      map_is_revealed: { Args: { m: string }; Returns: boolean };
      mark_handout_seen: { Args: { p_handout: string }; Returns: boolean };
      mark_seen: { Args: { p_campaign: string }; Returns: undefined };
      mark_thread_read: { Args: { p_campaign: string; p_player: string }; Returns: number };
      max_spell_level: { Args: { p_class: string; p_level: number }; Returns: number };
      member_role: { Args: { p_campaign: string; p_user: string }; Returns: string };
      message_threads: {
        Args: { p_campaign: string };
        Returns: {
          last_at: string;
          last_body: string;
          last_kind: string;
          last_sender: string;
          player_id: string;
          unread: number;
        }[];
      };
      move_coins: {
        Args: {
          p_cp: number;
          p_gp: number;
          p_note: string;
          p_owner_id: string;
          p_owner_type: string;
          p_pp: number;
          p_sign: number;
          p_source: string;
          p_sp: number;
        };
        Returns: undefined;
      };
      move_entity: {
        Args: { p_entity: string; p_folder: string; p_sort_order?: number };
        Returns: {
          campaign_id: string;
          created_at: string;
          folder_id: string | null;
          id: string;
          name: string;
          sort_order: number;
          tags: string[];
          type: Database['public']['Enums']['entity_type'];
          updated_at: string;
          visible_to_players: boolean;
        };
        SetofOptions: {
          from: '*';
          to: 'entities';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      move_folder: {
        Args: { p_folder: string; p_parent: string; p_sort_order?: number };
        Returns: {
          campaign_id: string;
          created_at: string;
          id: string;
          name: string;
          parent_id: string | null;
          sort_order: number;
        };
        SetofOptions: {
          from: '*';
          to: 'entity_folders';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      move_group: {
        Args: { p_actor: string; p_group: string; p_map: string; p_passives: Json; p_region: string };
        Returns: Json;
      };
      move_item: { Args: { p_item: string; p_quantity: number; p_to_id: string; p_to_type: string }; Returns: string };
      my_check_requests: {
        Args: { p_campaign: string; p_open_only?: boolean };
        Returns: {
          answered: string[];
          character_ids: string[];
          created_at: string;
          dc: number;
          id: string;
          kind: string;
          mode: string;
          npc_entity_id: string;
          prompt: string;
          reason: string;
          show_odds: boolean;
          skill_or_ability: string;
          status: string;
        }[];
      };
      name_key: { Args: { t: string }; Returns: string };
      notify_users: {
        Args: { p_campaign: string; p_event: string; p_payload: Json; p_users: string[] };
        Returns: undefined;
      };
      offer_check: {
        Args: {
          p_campaign: string;
          p_character_ids: string[];
          p_dc: number;
          p_key: string;
          p_kind: string;
          p_mode: string;
          p_npc?: string;
          p_prompt: string;
          p_reason: string;
          p_show_odds: boolean;
        };
        Returns: string;
      };
      offer_transfer: {
        Args: { p_item: string; p_quantity?: number; p_to_character: string };
        Returns: {
          campaign_id: string;
          created_at: string;
          created_by: string | null;
          from_id: string | null;
          from_name: string;
          from_type: string;
          id: string;
          item_id: string | null;
          item_name: string;
          quantity: number;
          resolved_at: string | null;
          seq: number;
          status: string;
          to_id: string | null;
          to_name: string;
          to_type: string;
        };
        SetofOptions: {
          from: '*';
          to: 'item_transfers';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      official_party: { Args: { c: string }; Returns: string };
      owner_campaign: { Args: { p_id: string; p_type: string }; Returns: string };
      owner_name: { Args: { p_id: string; p_type: string }; Returns: string };
      owns_character: { Args: { c: string }; Returns: boolean };
      page_campaign: { Args: { p: string }; Returns: string };
      parent_map: { Args: { m: string }; Returns: string };
      party_campaign: { Args: { p: string }; Returns: string };
      party_roster: {
        Args: { p_campaign: string };
        Returns: {
          ability_scores: Json;
          character_id: string;
          effects: Json;
          name: string;
        }[];
      };
      pin_campaign: { Args: { p: string }; Returns: string };
      pin_is_revealed: { Args: { p: string }; Returns: boolean };
      plays_character: { Args: { c: string }; Returns: boolean };
      purge_deleted_campaigns: { Args: Record<PropertyKey, never>; Returns: number };
      realtime_can_read: { Args: { p_topic: string }; Returns: boolean };
      realtime_can_track: { Args: { p_topic: string }; Returns: boolean };
      record_discovery: { Args: { p_content: string; p_group: string; p_state: string }; Returns: boolean };
      refresh_links: {
        Args: { p_body: string; p_campaign: string; p_kind: string; p_source: string };
        Returns: undefined;
      };
      region_campaign: { Args: { r: string }; Returns: string };
      remove_link: { Args: { p_link: string }; Returns: undefined };
      rename_entity: {
        Args: { p_entity: string; p_name: string };
        Returns: {
          campaign_id: string;
          created_at: string;
          folder_id: string | null;
          id: string;
          name: string;
          sort_order: number;
          tags: string[];
          type: Database['public']['Enums']['entity_type'];
          updated_at: string;
          visible_to_players: boolean;
        };
        SetofOptions: {
          from: '*';
          to: 'entities';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      rename_folder: {
        Args: { p_folder: string; p_name: string };
        Returns: {
          campaign_id: string;
          created_at: string;
          id: string;
          name: string;
          parent_id: string | null;
          sort_order: number;
        };
        SetofOptions: {
          from: '*';
          to: 'entity_folders';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      request_pause: { Args: { p_anonymous?: boolean; p_campaign: string }; Returns: undefined };
      require_dm: { Args: { c: string }; Returns: undefined };
      require_owner_or_dm: { Args: { p_character: string }; Returns: undefined };
      reresolve_links: { Args: { p_campaign: string; p_names: string[] }; Returns: undefined };
      resolve_link: { Args: { p_campaign: string; p_name: string }; Returns: Record<string, unknown> };
      restore_campaign: { Args: { p_campaign: string }; Returns: undefined };
      resume_table: { Args: { p_campaign: string }; Returns: undefined };
      reveal_content: { Args: { p_content: string; p_group: string; p_state: string }; Returns: undefined };
      reveal_in_web: { Args: { p_id: string; p_kind: string }; Returns: boolean };
      reveal_link: {
        Args: { p_hidden?: boolean; p_link: string };
        Returns: {
          a_id: string;
          b_id: string;
          campaign_id: string;
          created_at: string;
          hidden: boolean;
          id: string;
          label_ab: string;
          label_ba: string;
        };
        SetofOptions: {
          from: '*';
          to: 'entity_links';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      roll_ability_scores: {
        Args: { p_campaign: string };
        Returns: {
          bonus: number;
          bonus_breakdown: Json | null;
          campaign_id: string;
          character_id: string | null;
          created_at: string;
          crit: boolean;
          dice: number[];
          fumble: boolean;
          hidden: boolean;
          id: string;
          kept: number;
          kind: string;
          label: string;
          mode: string;
          rolled_by: string;
          success: boolean | null;
          target: number | null;
          total: number;
        };
        SetofOptions: {
          from: '*';
          to: 'rolls';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      roll_d20: {
        Args: {
          p_actor: string;
          p_bonus: number;
          p_breakdown?: Json;
          p_campaign: string;
          p_character: string;
          p_hidden?: boolean;
          p_kind: string;
          p_label: string;
          p_mode: string;
          p_target: number;
        };
        Returns: {
          bonus: number;
          bonus_breakdown: Json | null;
          campaign_id: string;
          character_id: string | null;
          created_at: string;
          crit: boolean;
          dice: number[];
          fumble: boolean;
          hidden: boolean;
          id: string;
          kept: number;
          kind: string;
          label: string;
          mode: string;
          rolled_by: string;
          success: boolean | null;
          target: number | null;
          total: number;
        };
        SetofOptions: {
          from: '*';
          to: 'rolls';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      roll_die: { Args: { sides: number }; Returns: number };
      roll_for_request: {
        Args: {
          p_actor: string;
          p_bonus: number;
          p_breakdown: Json;
          p_character: string;
          p_label: string;
          p_mode: string;
          p_request: string;
        };
        Returns: {
          bonus: number;
          bonus_breakdown: Json | null;
          campaign_id: string;
          character_id: string | null;
          created_at: string;
          crit: boolean;
          dice: number[];
          fumble: boolean;
          hidden: boolean;
          id: string;
          kept: number;
          kind: string;
          label: string;
          mode: string;
          rolled_by: string;
          success: boolean | null;
          target: number | null;
          total: number;
        };
        SetofOptions: {
          from: '*';
          to: 'rolls';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      roll_hit_die: {
        Args: { p_character: string };
        Returns: {
          bonus: number;
          bonus_breakdown: Json | null;
          campaign_id: string;
          character_id: string | null;
          created_at: string;
          crit: boolean;
          dice: number[];
          fumble: boolean;
          hidden: boolean;
          id: string;
          kept: number;
          kind: string;
          label: string;
          mode: string;
          rolled_by: string;
          success: boolean | null;
          target: number | null;
          total: number;
        };
        SetofOptions: {
          from: '*';
          to: 'rolls';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      roll_outcome: {
        Args: { p_bonus: number; p_dice: number[]; p_kind: string; p_mode: string; p_target: number };
        Returns: Record<string, unknown>;
      };
      roll_pool: { Args: { count: number; sides: number }; Returns: number[] };
      roll_random_encounter: { Args: { p_region: string }; Returns: Json };
      rotate_invite_code: { Args: { p_campaign: string }; Returns: string };
      say_line: {
        Args: {
          p_group_ids: string[];
          p_npc: string;
          p_options: Json;
          p_save_to_log?: boolean;
          p_save_to_npc?: boolean;
          p_text: string;
        };
        Returns: Json;
      };
      search_region: {
        Args: {
          p_actor: string;
          p_bonus: number;
          p_bonuses: Json;
          p_breakdown: Json;
          p_character: string;
          p_mode: string;
        };
        Returns: Json;
      };
      send_message: {
        Args: { p_body: string; p_campaign: string; p_kind?: string; p_player: string; p_save_note?: boolean };
        Returns: string;
      };
      send_realtime_event: {
        Args: { p_campaign: string; p_channel: string; p_event: string; p_payload: Json; p_target?: string };
        Returns: Json;
      };
      set_campaign_setting: { Args: { p_campaign: string; p_key: string; p_value: Json }; Returns: undefined };
      set_table_music: {
        Args: {
          p_campaign: string;
          p_video: string;
          p_playlist: string;
          p_index: number;
          p_label: string;
          p_playing: boolean;
          p_position: number;
        };
        Returns: Json;
      };
      set_daylight_hours: { Args: { p_campaign: string; p_end: number; p_start: number }; Returns: undefined };
      set_entity_visibility: {
        Args: { p_entity: string; p_visible: boolean };
        Returns: {
          campaign_id: string;
          created_at: string;
          folder_id: string | null;
          id: string;
          name: string;
          sort_order: number;
          tags: string[];
          type: Database['public']['Enums']['entity_type'];
          updated_at: string;
          visible_to_players: boolean;
        };
        SetofOptions: {
          from: '*';
          to: 'entities';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      set_game_date: {
        Args: {
          p_campaign: string;
          p_confirm_rewind?: boolean;
          p_day: number;
          p_reason?: string;
          p_seconds_into_day?: number;
        };
        Returns: number;
      };
      set_inspiration: { Args: { p_character: string; p_on: boolean }; Returns: undefined };
      set_item_worn: {
        Args: { p_field: string; p_item: string; p_value: boolean };
        Returns: {
          attuned: boolean;
          bound: boolean;
          campaign_id: string;
          created_at: string;
          definition: NonNullable<Json>;
          entity_id: string;
          equipped: boolean;
          kind: string;
          owner_id: string | null;
          owner_type: string;
          quantity: number;
          rarity: string | null;
          requires_attunement: boolean;
          srd_ref: string | null;
          value_cp: number;
          weight: number | null;
        };
        SetofOptions: {
          from: '*';
          to: 'items';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      set_member_role: { Args: { p_campaign: string; p_role: string; p_user: string }; Returns: undefined };
      set_prepared_spells: { Args: { p_character: string; p_prepared: string[] }; Returns: Json };
      set_spotlight: { Args: { p_campaign: string; p_group: string; p_summary?: string }; Returns: undefined };
      shares_campaign: { Args: { other: string }; Returns: boolean };
      show_handout: {
        Args: { p_audience: string; p_group?: string; p_handout: string; p_users?: string[] };
        Returns: string[];
      };
      simple_long_rest: {
        Args: { p_character: string };
        Returns: {
          campaign_id: string;
          character_id: string;
          created_at: string;
          created_by: string | null;
          details: NonNullable<Json>;
          id: string;
          kind: string;
        };
        SetofOptions: {
          from: '*';
          to: 'rest_events';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      simple_long_rest_party: { Args: { p_campaign: string }; Returns: number };
      simple_short_rest: {
        Args: { p_character: string };
        Returns: {
          campaign_id: string;
          character_id: string;
          created_at: string;
          created_by: string | null;
          details: NonNullable<Json>;
          id: string;
          kind: string;
        };
        SetofOptions: {
          from: '*';
          to: 'rest_events';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      simple_short_rest_party: { Args: { p_campaign: string }; Returns: number };
      simplify_fog: { Args: { p_group: string; p_map: string; p_strokes: Json }; Returns: number };
      spawn_rule_ok: { Args: { r: Json }; Returns: boolean };
      spell_state_for: {
        Args: { p_character: string };
        Returns: {
          campaign_id: string;
          character_id: string;
          concentration: Json | null;
          prepare_open: boolean;
          slots_used: number[];
          updated_at: string;
        };
        SetofOptions: {
          from: '*';
          to: 'character_spell_state';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      split_party_gold: { Args: { p_party: string }; Returns: undefined };
      target_campaign: { Args: { p_target_id: string; p_target_type: string }; Returns: string };
      transfer_campaign: { Args: { p_campaign: string; p_user: string }; Returns: undefined };
      unattune_item: {
        Args: { p_item: string };
        Returns: {
          attuned: boolean;
          bound: boolean;
          campaign_id: string;
          created_at: string;
          definition: NonNullable<Json>;
          entity_id: string;
          equipped: boolean;
          kind: string;
          owner_id: string | null;
          owner_type: string;
          quantity: number;
          rarity: string | null;
          requires_attunement: boolean;
          srd_ref: string | null;
          value_cp: number;
          weight: number | null;
        };
        SetofOptions: {
          from: '*';
          to: 'items';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      unequip_item: {
        Args: { p_item: string };
        Returns: {
          attuned: boolean;
          bound: boolean;
          campaign_id: string;
          created_at: string;
          definition: NonNullable<Json>;
          entity_id: string;
          equipped: boolean;
          kind: string;
          owner_id: string | null;
          owner_type: string;
          quantity: number;
          rarity: string | null;
          requires_attunement: boolean;
          srd_ref: string | null;
          value_cp: number;
          weight: number | null;
        };
        SetofOptions: {
          from: '*';
          to: 'items';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      unused_ability_roll: {
        Args: { p_campaign: string; p_user: string };
        Returns: {
          bonus: number;
          bonus_breakdown: Json | null;
          campaign_id: string;
          character_id: string | null;
          created_at: string;
          crit: boolean;
          dice: number[];
          fumble: boolean;
          hidden: boolean;
          id: string;
          kept: number;
          kind: string;
          label: string;
          mode: string;
          rolled_by: string;
          success: boolean | null;
          target: number | null;
          total: number;
        };
        SetofOptions: {
          from: '*';
          to: 'rolls';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      unused_hit_die_roll: {
        Args: { p_character: string; p_level: number };
        Returns: {
          bonus: number;
          bonus_breakdown: Json | null;
          campaign_id: string;
          character_id: string | null;
          created_at: string;
          crit: boolean;
          dice: number[];
          fumble: boolean;
          hidden: boolean;
          id: string;
          kept: number;
          kind: string;
          label: string;
          mode: string;
          rolled_by: string;
          success: boolean | null;
          target: number | null;
          total: number;
        };
        SetofOptions: {
          from: '*';
          to: 'rolls';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      use_feature: { Args: { p_amount?: number; p_character: string; p_feature: string }; Returns: Json };
      use_resource: {
        Args: { p_amount?: number; p_character: string; p_feature: string; p_options?: Json };
        Returns: Json;
      };
      weather_zone_campaign: { Args: { z: string }; Returns: string };
      withdraw_from_party: { Args: { p_character: string; p_coins: Json; p_note?: string }; Returns: undefined };
    };
    Enums: {
      entity_type: 'npc' | 'location' | 'item' | 'faction' | 'lore' | 'player' | 'party' | 'session';
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, 'public'>];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    keyof (DefaultSchema['Tables'] & DefaultSchema['Views']) | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    ? (DefaultSchema['Tables'] & DefaultSchema['Views'])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema['Enums'] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums']
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums'][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema['Enums']
    ? DefaultSchema['Enums'][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema['CompositeTypes'] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes']
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes'][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema['CompositeTypes']
    ? DefaultSchema['CompositeTypes'][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {
      entity_type: ['npc', 'location', 'item', 'faction', 'lore', 'player', 'party', 'session'],
    },
  },
} as const;
