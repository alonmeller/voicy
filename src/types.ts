/* Hand-written database types matching supabase/schema.sql */
type T<Row, Req extends keyof Row = never> = {
  Row: Row;
  Insert: Partial<Row> & Pick<Row, Req>;
  Update: Partial<Row>;
  Relationships: [];
};

export type Profile = {
  user_id: string; username: string; display_name: string | null; bio: string | null; avatar_url: string | null;
  followers_count: number; following_count: number; onboarded: boolean; created_at: string;
};
export type Post = {
  id: string; user_id: string; kind: "post" | "moment"; audio_url: string; duration: number; title: string | null;
  transcript: string | null; tags: string[]; likes_count: number; replies_count: number; reports_count: number;
  hidden: boolean; created_at: string;
};
export type Reply = { id: string; post_id: string; user_id: string; audio_url: string; duration: number; transcript: string | null; created_at: string };
export type Like = { post_id: string; user_id: string; created_at: string };
export type Follow = { follower_id: string; following_id: string; created_at: string };
export type Bookmark = { user_id: string; post_id: string; created_at: string };
export type Play = { user_id: string; post_id: string; position_seconds: number; completed_at: string | null; updated_at: string };
export type Notification = { id: string; user_id: string; actor_id: string; type: string; post_id: string | null; read: boolean; created_at: string };
export type Conversation = { id: string; participant_1: string; participant_2: string; last_message_at: string; last_message_text: string | null; created_at: string };
export type Message = {
  id: string; conversation_id: string; sender_id: string; type: "text" | "voice"; content: string | null; audio_url: string | null;
  duration: number | null; read: boolean; created_at: string;
};
export type Block = { blocker_id: string; blocked_id: string; created_at: string };
export type Report = { id: string; reporter_id: string; post_id: string | null; reported_user_id: string | null; reason: string; created_at: string };

export type Database = {
  public: {
    Tables: {
      profiles: T<Profile, "user_id" | "username">;
      voice_posts: T<Post, "user_id" | "audio_url" | "duration">;
      voice_replies: T<Reply, "post_id" | "user_id" | "audio_url" | "duration">;
      post_likes: T<Like, "post_id" | "user_id">;
      followers: T<Follow, "follower_id" | "following_id">;
      bookmarks: T<Bookmark, "user_id" | "post_id">;
      post_plays: T<Play, "user_id" | "post_id">;
      notifications: T<Notification, "user_id" | "actor_id" | "type">;
      conversations: T<Conversation, "participant_1" | "participant_2">;
      messages: T<Message, "conversation_id" | "sender_id">;
      user_blocks: T<Block, "blocker_id" | "blocked_id">;
      reports: T<Report, "reporter_id" | "reason">;
    };
    Views: { [_ in never]: never };
    Functions: { [_ in never]: never };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
};
