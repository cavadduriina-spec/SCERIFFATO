const {
  Client,
  GatewayIntentBits,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  Events,
  SlashCommandBuilder,
  REST,
  Routes,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle
} = require('discord.js');

// ENV
const TOKEN = process.env.TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const GUILD_ID = process.env.GUILD_ID;
const CHANNEL_ID = process.env.CHANNEL_ID;
const FATTURE_CHANNEL_ID = process.env.FATTURE_CHANNEL_ID;
const ADMIN_ROLE = process.env.ADMIN_ROLE_ID;

// DATABASE (temporaneo)
let data = {};
let inServizio = new Set();

// ---------------- TEMPO ----------------
function formatTime(ms = 0) {
  let sec = Math.floor(ms / 1000);

  let g = Math.floor(sec / 86400);
  sec %= 86400;
  let h = Math.floor(sec / 3600);
  sec %= 3600;
  let m = Math.floor(sec / 60);
  let s = sec % 60;

  return `${g}g ${h}h ${m}m ${s}s`;
}

// ---------------- PERMESSI ----------------
function isAdmin(member) {
  return member.roles.cache.has(ADMIN_ROLE);
}

// ---------------- CLIENT ----------------
const client = new Client({
  intents: [GatewayIntentBits.Guilds]
});

// ---------------- READY ----------------
client.once(Events.ClientReady, async () => {
  console.log(`Online: ${client.user.tag}`);

  // PANNELLO CARTELLINO
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('timbra').setLabel('🟢 Timbra').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('stimbra').setLabel('🔴 Stimbra').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('info').setLabel('📊 Info').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('servizio').setLabel('👮 In servizio').setStyle(ButtonStyle.Secondary)
  );

  const channel = await client.channels.fetch(CHANNEL_ID);
  await channel.send({
    content: "**📋 CARTELLINO SCERIFFATO**",
    components: [row]
  });

  // PANNELLO MULTE / FATTURE
  const fattureRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('multa').setLabel('💸 Multa').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('fattura').setLabel('🧾 Fattura').setStyle(ButtonStyle.Primary)
  );

  const fattureChannel = await client.channels.fetch(FATTURE_CHANNEL_ID);
  await fattureChannel.send({
    content: "**💼 GESTIONE MULTE & FATTURE**",
    components: [fattureRow]
  });
});

// ---------------- INTERAZIONI ----------------
client.on(Events.InteractionCreate, async interaction => {

  // ---------------- BOTTONI ----------------
  if (interaction.isButton()) {

    const id = interaction.user.id;

    if (!data[id]) data[id] = { totale: 0, start: null, multe: [], fatture: [] };

    // TIMBRA
    if (interaction.customId === "timbra") {
      if (data[id].start)
        return interaction.reply({ content: "Sei già in servizio!", ephemeral: true });

      data[id].start = Date.now();
      inServizio.add(id);

      return interaction.reply({ content: "✅ Timbrato", ephemeral: true });
    }

    // STIMBRA
    if (interaction.customId === "stimbra") {
      if (!data[id].start)
        return interaction.reply({ content: "Non sei in servizio!", ephemeral: true });

      const durata = Date.now() - data[id].start;

      data[id].totale += durata;
      data[id].start = null;
      inServizio.delete(id);

      return interaction.reply({
        content: `⏱️ Turno: ${formatTime(durata)}`,
        ephemeral: true
      });
    }

    // INFO
    if (interaction.customId === "info") {
      let totale = data[id].totale;

      if (data[id].start)
        totale += Date.now() - data[id].start;

      return interaction.reply({
        content: `📊 Totale: ${formatTime(totale)}
💸 Multe: ${data[id].multe.length}
🧾 Fatture: ${data[id].fatture.length}`,
        ephemeral: true
      });
    }

    // SERVIZIO
    if (interaction.customId === "servizio") {
      if (inServizio.size === 0)
        return interaction.reply({ content: "Nessuno in servizio", ephemeral: true });

      const lista = [...inServizio].map(x => `<@${x}>`).join("\n");

      return interaction.reply({
        content: `👮 In servizio:\n${lista}`,
        ephemeral: true
      });
    }

    // MULTE / FATTURE
    if (interaction.customId === "multa" || interaction.customId === "fattura") {

      if (!isAdmin(interaction.member)) {
        return interaction.reply({ content: "❌ Non autorizzato", ephemeral: true });
      }

      const modal = new ModalBuilder()
        .setCustomId(interaction.customId)
        .setTitle(interaction.customId === "multa" ? "Emetti Multa" : "Emetti Fattura");

      const utente = new TextInputBuilder()
        .setCustomId('utente')
        .setLabel("Tag utente (@utente)")
        .setStyle(TextInputStyle.Short);

      const motivo = new TextInputBuilder()
        .setCustomId('motivo')
        .setLabel("Motivo")
        .setStyle(TextInputStyle.Paragraph);

      const importo = new TextInputBuilder()
        .setCustomId('importo')
        .setLabel("Importo (€)")
        .setStyle(TextInputStyle.Short);

      modal.addComponents(
        new ActionRowBuilder().addComponents(utente),
        new ActionRowBuilder().addComponents(motivo),
        new ActionRowBuilder().addComponents(importo)
      );

      return interaction.showModal(modal);
    }
  }

  // ---------------- MODAL ----------------
  if (interaction.isModalSubmit()) {

    const userInput = interaction.fields.getTextInputValue('utente');
    const motivo = interaction.fields.getTextInputValue('motivo');
    const importo = parseInt(interaction.fields.getTextInputValue('importo'));

    const targetId = userInput.replace(/[<@!>]/g, "");

    if (!data[targetId]) {
      data[targetId] = { totale: 0, start: null, multe: [], fatture: [] };
    }

    const entry = {
      da: interaction.user.id,
      motivo,
      importo,
      data: Date.now()
    };

    if (interaction.customId === "multa") {
      data[targetId].multe.push(entry);
    } else {
      data[targetId].fatture.push(entry);
    }

    return interaction.reply({
      content: `✅ Registrato per <@${targetId}>`,
      ephemeral: true
    });
  }

  // ---------------- COMANDI ----------------
  if (interaction.isChatInputCommand()) {

    const userId = interaction.user.id;

    // INFO BASE
    if (interaction.commandName === "info") {
      let user = data[userId] || { totale: 0, multe: [], fatture: [] };

      return interaction.reply(`📊 Ore: ${formatTime(user.totale)}
💸 Multe: ${user.multe.length}
🧾 Fatture: ${user.fatture.length}`);
    }

    // SOLO ADMIN
    if (!isAdmin(interaction.member)) {
      return interaction.reply({ content: "❌ Non autorizzato", ephemeral: true });
    }

    // SCHEDA
    if (interaction.commandName === "scheda") {
      const user = interaction.options.getUser("utente");
      let d = data[user.id] || { totale: 0, multe: [], fatture: [] };

      let multe = d.multe.map(m => `💸 ${m.importo}€ - ${m.motivo}`).join("\n") || "Nessuna";
      let fatture = d.fatture.map(f => `🧾 ${f.importo}€ - ${f.motivo}`).join("\n") || "Nessuna";

      return interaction.reply(`
👤 ${user}

📊 Ore: ${formatTime(d.totale)}

💸 MULTE:
${multe}

🧾 FATTURE:
${fatture}
`);
    }

    // INFO TUTTI
    if (interaction.commandName === "info_tutti") {

      if (Object.keys(data).length === 0)
        return interaction.reply("Nessun dato");

      const msg = Object.entries(data)
        .map(([id, d]) =>
          `<@${id}> → ${formatTime(d.totale)} | 💸 ${d.multe.length} | 🧾 ${d.fatture.length}`
        )
        .join("\n");

      return interaction.reply(msg);
    }

    // RESET UTENTE
    if (interaction.commandName === "reset_utente") {
      const user = interaction.options.getUser("utente");

      data[user.id] = { totale: 0, start: null, multe: [], fatture: [] };

      return interaction.reply(`♻️ Resettato ${user}`);
    }
  }
});

// ---------------- REGISTRA COMANDI ----------------
const commands = [
  new SlashCommandBuilder().setName("info").setDescription("Le tue statistiche"),

  new SlashCommandBuilder()
    .setName("scheda")
    .setDescription("Scheda utente")
    .addUserOption(o => o.setName("utente").setRequired(true)),

  new SlashCommandBuilder()
    .setName("info_tutti")
    .setDescription("Statistiche di tutti"),

  new SlashCommandBuilder()
    .setName("reset_utente")
    .setDescription("Reset utente")
    .addUserOption(o => o.setName("utente").setRequired(true))
];

const rest = new REST({ version: '10' }).setToken(TOKEN);

(async () => {
  await rest.put(
    Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID),
    { body: commands }
  );
})();

client.login(TOKEN);