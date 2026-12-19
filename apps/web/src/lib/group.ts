export type GroupMember = {
  user_id: string;
  display_name: string | null;
  slug: string | null;
  avatar_url: string | null;
  is_private: boolean;
  is_me: boolean;
  is_admin: boolean;
  following: boolean;
  pending: boolean;
};

export type GroupPageData = {
  id: string;
  name: string;
  owner_id: string;
  members: GroupMember[];
};
