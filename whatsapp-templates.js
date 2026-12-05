// Definizione template WhatsApp. I nomi e i parametri devono combaciare
// ESATTAMENTE con quelli approvati su Meta Business.
module.exports = {
  ordine_confermato: {
    description: 'Conferma ordine al cliente',
    params: ['nome', 'id', 'totale', 'riepilogo'],
    // Testo solo per mock e documentazione. Il vero testo è su Meta.
    mockText: 'Ciao {nome}, grazie per aver scelto noi! Il tuo ordine #{id} è confermato. Totale: {totale}. Riepilogo: {riepilogo}. Buona serata!'
  },
  ordine_in_preparazione: {
    description: 'Ordine in preparazione',
    params: ['nome', 'id'],
    mockText: 'Ciao {nome}, il tuo ordine #{id} è in preparazione. Ti avvisiamo appena è pronto!'
  },
  ordine_pronto: {
    description: 'Ordine pronto',
    params: ['nome', 'id', 'tipo'],
    mockText: 'Ciao {nome}, il tuo ordine #{id} ({tipo}) è pronto!'
  },
  rider_in_arrivo: {
    description: 'Rider partito',
    params: ['nome', 'id', 'rider'],
    mockText: 'Ciao {nome}, il rider {rider} è partito con il tuo ordine #{id}. Arriva tra pochi minuti!'
  }
};
