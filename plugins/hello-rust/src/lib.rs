use extism_pdk::*;
use roboteco::*;

/// `/hello` styles: the value the handler matches on, then how each language shows it.
const STYLES: [(&str, &str, &str); 3] =
    [("friendly", "friendly", "amigável"), ("loud", "loud", "alto"), ("pirate", "pirate", "pirata")];
const FLAVORS: [(&str, &str, &str); 3] =
    [("vanilla", "Vanilla", "Baunilha"), ("chocolate", "Chocolate", "Chocolate"), ("mint", "Mint", "Menta")];
const BLURPLE: u32 = 0x5865F2;

#[plugin_fn]
pub fn manifest() -> FnResult<Json<Manifest>> {
    Ok(Json(
        Manifest::new("hello", "0.6.0")
            .uses(&["kv.increment", "levels.get"])
            .context(&["member", "guild"])
            .command(
                CommandSpec::new("hello", "Say hello")
                    .localized("pt-BR", "ola", "Diz olá")
                    .option(OptionSpec::user("who", "Who to greet").localized("pt-BR", "quem", "Quem cumprimentar"))
                    .option(OptionSpec::string("style", "How to say it").autocomplete().localized("pt-BR", "estilo", "Como dizer")),
            )
            .command(
                CommandSpec::new("hello-world", "Say hello world to whoever ran it")
                    .localized("pt-BR", "ola-mundo", "Diz olá mundo para quem rodou"),
            )
            .command(
                CommandSpec::new("count", "Count how many times you ran this")
                    .localized("pt-BR", "contar", "Conta quantas vezes você usou isto"),
            )
            .command(
                CommandSpec::new("profile", "Show someone's profile")
                    .localized("pt-BR", "perfil", "Mostra o perfil de alguém")
                    .option(OptionSpec::user("who", "Whose profile (default you)").localized("pt-BR", "quem", "De quem")),
            )
            .command(CommandSpec::new("flavor", "Pick an ice cream flavor").localized("pt-BR", "sabor", "Escolhe um sabor de sorvete"))
            .command(CommandSpec::new("feedback", "Send feedback").localized("pt-BR", "opiniao", "Manda sua opinião"))
            .context_menu(ContextMenu::user("Profile").localized("pt-BR", "Perfil"))
            .context_menu(ContextMenu::message("Quote").localized("pt-BR", "Citar")),
    ))
}

/// Slash commands and context menus.
#[plugin_fn]
pub fn handle_command(Json(cmd): Json<Command>) -> FnResult<Json<Response>> {
    let response = match (cmd.kind, cmd.command.as_str()) {
        (Kind::UserMenu, _) => match cmd.target_member() {
            Some(member) => Response::private(profile(&cmd, member)?),
            None => Response::private(not_here(&cmd)),
        },
        (Kind::MessageMenu, _) => quote(&cmd),
        (_, "hello") => hello(&cmd),
        (_, "hello-world") => hello_world(&cmd),
        (_, "count") => Response::reply(counter(&cmd)?),
        (_, "profile") => match cmd.member("who").or(cmd.context.member.as_ref()) {
            Some(member) => Response::reply(profile(&cmd, member)?),
            None => Response::private(not_here(&cmd)),
        },
        (_, "flavor") => Response::reply(
            Message::text(tr(&cmd, "Which flavor?", "Qual sabor?")).select(
                FLAVORS.iter().fold(
                    Select::new("flavor").placeholder(tr(&cmd, "Pick one", "Escolha um")),
                    |select, &(value, en, pt)| select.option(tr(&cmd, en, pt), value),
                ),
            ),
        ),
        (_, "feedback") => Response::modal(
            Modal::new("feedback", tr(&cmd, "Feedback", "Opinião"))
                .short("title", tr(&cmd, "Title", "Título"))
                .max_length(80)
                .paragraph("details", tr(&cmd, "Details", "Detalhes"))
                .optional()
                .placeholder(tr(&cmd, "Anything else?", "Mais alguma coisa?")),
        ),
        (_, other) => Response::private(format!("{} {other}.", tr(&cmd, "Unknown command", "Comando desconhecido:"))),
    };
    Ok(Json(response))
}

/// Button clicks, select picks and form submits, by the id the plugin gave them.
#[plugin_fn]
pub fn handle_component(Json(cmd): Json<Command>) -> FnResult<Json<Response>> {
    let response = match cmd.component_id() {
        "count" => Response::update(counter(&cmd)?),
        "flavor" => {
            let picked = FLAVORS
                .iter()
                .find(|(value, _, _)| Some(*value) == cmd.value())
                .map_or(tr(&cmd, "nothing", "nada"), |&(_, en, pt)| tr(&cmd, en, pt));
            let line = tr(&cmd, "picked", "escolheu");
            Response::update(format!("<@{}> {line} **{picked}**.", cmd.user_id))
        }
        "feedback" => Response::private(
            Embed::new()
                .title(cmd.field("title").unwrap_or_default())
                .description(
                    cmd.field("details")
                        .filter(|d| !d.is_empty())
                        .unwrap_or(tr(&cmd, "(no details)", "(sem detalhes)")),
                )
                .footer(tr(&cmd, "Thanks for the feedback!", "Obrigado pela opinião!")),
        ),
        other => Response::private(format!("{} {other}.", tr(&cmd, "Unknown component", "Componente desconhecido:"))),
    };
    Ok(Json(response))
}

#[plugin_fn]
pub fn autocomplete(Json(cmd): Json<Command>) -> FnResult<Json<Choices>> {
    let typed = cmd.focused.as_ref().map(|f| f.value.to_lowercase()).unwrap_or_default();
    let choices = STYLES
        .iter()
        .map(|&(value, en, pt)| (tr(&cmd, en, pt), value))
        .filter(|(name, _)| name.to_lowercase().starts_with(&typed))
        .fold(Choices::default(), |choices, (name, value)| choices.choice(name, value));
    Ok(Json(choices))
}

fn hello(cmd: &Command) -> Response {
    let who = cmd.id("who").unwrap_or(&cmd.user_id);
    let line = format!("{}, <@{who}>!", if cmd.is_portuguese() { "Olá" } else { "Hello" });
    Response::reply(match cmd.string("style") {
        Some("loud") => format!("{}!!", line.to_uppercase()),
        Some("pirate") => format!("Ahoy! {line} ☠️"),
        _ => line,
    })
}

/// `/hello-world`: the smallest end-to-end check that a plugin loaded and can answer.
fn hello_world(cmd: &Command) -> Response {
    Response::reply(if cmd.is_portuguese() {
        format!("Olá, mundo! Prazer, <@{}>.", cmd.user_id)
    } else {
        format!("Hello, world! Nice to meet you, <@{}>.", cmd.user_id)
    })
}

/// `/count` and its button both bump the counter of whoever used them.
fn counter(cmd: &Command) -> Result<Message, Error> {
    let total = kv::increment(&format!("count:{}", cmd.user_id), 1)?;
    let text = if cmd.is_portuguese() {
        format!("<@{}> contou **{total}** vez(es).", cmd.user_id)
    } else {
        format!("<@{}> has counted **{total}** time(s).", cmd.user_id)
    };
    Ok(Message::text(text).buttons([Button::primary("count", tr(cmd, "Count again", "Contar de novo")).emoji("➕")]))
}

fn profile(cmd: &Command, member: &Member) -> Result<Embed, Error> {
    let level = levels::get(&member.id)?;
    let rank = level.rank.map_or(tr(cmd, "unranked", "sem posição").to_string(), |r| format!("#{r}"));
    Ok(Embed::new()
        .author_with_icon(&member.display_name, &member.avatar_url)
        .color(BLURPLE)
        .inline_field(tr(cmd, "Level", "Nível"), level.level.to_string())
        .inline_field("XP", level.xp.to_string())
        .inline_field(tr(cmd, "Rank", "Posição"), rank)
        .footer(format!("{} {}", member.roles.len(), tr(cmd, "role(s)", "cargo(s)"))))
}

fn quote(cmd: &Command) -> Response {
    let Some(message) = cmd.target_message().filter(|m| !m.content.is_empty()) else {
        return Response::private(tr(cmd, "That message has no text to quote.", "Essa mensagem não tem texto para citar."));
    };
    Response::reply(Embed::new().description(format!("> {}\n\n<@{}>", message.content.replace('\n', "\n> "), message.author_id)).color(BLURPLE))
}

fn tr<'a>(cmd: &Command, en: &'a str, pt: &'a str) -> &'a str {
    if cmd.is_portuguese() { pt } else { en }
}

fn not_here(cmd: &Command) -> &'static str {
    tr(cmd, "That member is not in this server.", "Esse membro não está neste servidor.")
}
