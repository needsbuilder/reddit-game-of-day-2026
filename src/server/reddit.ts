// The Reddit port: the few things the game asks of Reddit. The real adapter
// is in src/server/devvit.ts, the fake for tests in src/server/reddit.fake.ts.
// Ids are plain strings here ("t3_abc", "t1_def"); the adapter narrows them.

/** A logged-in viewer. Logged-out visitors are null wherever this appears. */
export type ViewerId = { uid: string; name: string; avatar: string | null };

export type NewPost = {
  title: string;
  /** Goes into the post's postData: public, 2 KB at most. */
  card: {
    day: number;
    no: number;
    date: string;
    tier: number;
    plate: number[];
  };
  /** Shown where the interactive post cannot run. */
  fallback: string;
};

export type RedditPort = {
  /**
   * Submit the interactive post as the app account. A throw does not mean
   * nothing was made: the answer can be lost after Reddit accepted the post.
   */
  createPost(post: NewPost): Promise<{ id: string; url: string }>;
  /**
   * The app account's own post with exactly this title among the
   * subreddit's newest, or null. For looking before submitting again.
   */
  findPost(title: string): Promise<{ id: string; url: string } | null>;
  /**
   * A top-level comment on a post, as the app account. Returns its id. Like
   * createPost, a throw leaves it unknown whether the comment was made.
   */
  comment(postId: string, text: string): Promise<string>;
  /**
   * The app account's own top-level comment with exactly this text on a
   * post, or null. For looking before commenting again.
   */
  findComment(postId: string, text: string): Promise<string | null>;
  /** Distinguish and pin a comment of the app's. Safe to repeat. */
  sticky(commentId: string): Promise<void>;
  /**
   * A reply to a comment on the viewer's behalf (runAs USER). Answers the
   * reply's id and the name Reddit says it was posted under, or null when
   * Reddit does not say. Until Reddit has approved the app, or while the
   * viewer has not let it post for them, the reply can come out under the app
   * account's name instead: the caller compares `author` with the viewer's
   * name. Reddit decides who the viewer is from the request; `viewerName` is
   * for the fake, which has no request.
   */
  replyAsUser(
    commentId: string,
    text: string,
    viewerName: string
  ): Promise<{ id: string; author: string | null }>;
  /**
   * Delete one of the app account's own comments. Deleting one that is gone
   * already is not an error. A throw leaves it unknown whether it went.
   */
  deleteComment(commentId: string): Promise<void>;
  /** Who is asking, or null for a logged-out visitor. */
  viewer(): Promise<ViewerId | null>;
  /** A user's avatar URL, or null if they have none. May throw. */
  snoovatar(name: string): Promise<string | null>;
};
