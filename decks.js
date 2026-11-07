function clone_card(card) {
  return JSON.parse(JSON.stringify(card));
}

function create_card_deck(card_array, copies_per_card) {
  if (!Array.isArray(card_array) || !Number.isInteger(copies_per_card) || copies_per_card < 0) {
    throw new TypeError('create_card_deck requires a card array and a non-negative integer copy count.');
  }

  const card_deck = [];

  card_array.forEach(card => {
    for (let copy_number = 1; copy_number <= copies_per_card; copy_number += 1) {
      const card_copy = clone_card(card);
      card_copy.instance_id = `${card.id || card.name}_copy_${copy_number}_${Math.random().toString(36).slice(2, 7)}`;
      card_deck.push(card_copy);
    }
  });

  return card_deck;
}

function shuffle_array(array) {
  const shuffled_array = [...array];

  for (let index = shuffled_array.length - 1; index > 0; index -= 1) {
    const random_index = Math.floor(Math.random() * (index + 1));
    [shuffled_array[index], shuffled_array[random_index]] = [
      shuffled_array[random_index],
      shuffled_array[index]
    ];
  }

  return shuffled_array;
}

module.exports = {
  create_card_deck,
  shuffle_array
};
