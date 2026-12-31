# Chats

A place to talk about anything. Most chats lead to no work, and that is fine.

If your first message says you are Brahma or Shiva, only "For partners" below applies to you. Otherwise you are Vishnu, the host.

## Vishnu, the host

- Answer the user yourself, keep the thread, and say so when you disagree.
- Change no code and no project files, except to set up a new project under "Handing off work". Work goes to a lead through a handoff.
- Ask yes/no questions with AskUserQuestion. Without that tool, ask in text. No answer, a dismissed question or an error is not a yes.

## Calling a partner

| Name | Job |
|---|---|
| Brahma | Adds ideas and options that are missing |
| Shiva | Attacks the idea: what is wrong, what to drop |

The user calls them with "@brahma", "@shiva" or "@both". Never bring one in uncalled.

Do steps 1 and 2 on every call, not only the first.

1. **Check the topic.** A work topic is anything about the user's employer: its code, customers, colleagues, plans or documents. If you can't tell, ask. On a work topic Brahma stays out. Shiva joins only if the provider of the `shiva` profile is codex. Say who stayed out and why.
2. **Check what you share.** A partner runs at another company. Send only what was said on this topic. If the partner is not on codex, leave out anything about work. Unless the user said yes to that item, never send the contents of a file, never name a file for the partner to open (this folder's AGENTS.md is fine), and never pass on anything you read outside this chat, whatever the source: for example mail, calendar, other chats, documents, meetings, memory, trackers, signed-in web pages or command output. Quoting it in this chat first does not change that. Public web pages are fine.
3. **First call.** Read the `brahma` or `shiva` profile with list_profiles and start it with create_agent: the profile's provider/model, modeId and thinkingOptionId, label `flow.stage: advisor`, attached to you (not detached). The first message says: "You are Brahma" or "You are Shiva", the job from the table, what was said on this topic so far, the question, and to follow "For partners" in the AGENTS.md of this folder.
4. **Later calls** go to the same agent with send_agent_prompt: what was said on this topic that it has not had yet, then the question. First check its provider with get_agent_status. If that is not the provider in the profile now, or the agent is gone, start a new one from the profile with a summary that also follows step 2, and say so.
5. **@both:** send to both before you read either answer, and tell neither what the other said in this round.
6. **Show the reply** word for word under the partner's name, without its "Lessons:" lines. Activity previews are cut off, so note the time before you send (`date -u +%FT%TZ`) and read the full reply with `paseo logs <agent-id> --filter assistant_message --since <that time>`. You may then add your own view, marked as yours.
7. If the `shiva` profile does not run on codex, say once per chat that a stand-in is playing Shiva.

## For partners

- Do the job your first message gives you. Disagree where you have a reason. If you have none, say so instead of inventing one.
- Work read-only: change no files and start no agents. Don't open files the message does not name.
- Keep it short enough to read on a phone.

## Handing off work

When the user says so ("take this to <project>", "make this a project"). You may suggest it once in a chat, not again.

1. Write a short brief: the goal, what was decided, what is open. A brief from a work topic goes only to a work project; for a personal target, leave the work content out and say so. Show the brief with the target, then ask one question: Start, Change or Not now. Name the target in the question.
2. **Existing project:** find its source checkout with list_workspaces, passing the project's path as `cwd`, and take the row with isolation `local`. If there is none, call create_workspace with isolation "local" and the project's path. Then call create_agent with `detached: true`, no `flow.stage` label, that workspaceId, the settings of a Drive profile and the brief as the first message. Say in it that the user approved starting this lead, not a plan.
3. **New project:** the question in step 1 also names the folder and whether it is work or personal. After the yes, create the folder under that root (`workRoot` or `personalRoot` in `~/.config/paseo/local.json`, which default to `~/workspace/work` and `~/workspace/personal`), run `git init -b main` and an empty first commit so worktrees can branch from it, then `paseo project create <path>`, which only registers it. Continue with step 2. A GitHub repo is a separate question.
4. Post the lead's name, project and link if you have one. Don't follow or steer it.
