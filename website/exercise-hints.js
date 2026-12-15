// Examples are wiring only. Boundary names and colours agree with the
// exercises. Every path lists consecutive neighbours, including repeats.
function example(...paths) {
  const edges = paths.flatMap(path => path.slice(1).map((b,i) => [path[i], b]));
  const nodes = {};
  for (const name of edges.flat()) {
    if (name !== 'i' && name !== 'o') nodes[name] = [name[0], 0];
  }
  return { boundaries: ['i','o'], nodes, edges };
}

// Both ends give the same argument with the colours reversed.
function eitherEnd(...paths) {
  const flip = name => name === 'i' ? 'o' : name === 'o' ? 'i' :
    (name[0] === 'X' ? 'Z' : 'X') + name.slice(1);
  return [example(...paths), example(...paths.map(path => path.map(flip)))];
}

const through = ['i','X','Z','o'];
const square = [through, ['X','Z1','X1','Z']];
const green = ['Z1','Z2'], red = ['X1','X2'];

export const pushHint = {
  after: 6,
  text: 'Try pushing the middle spiders through each other just once. Now, what can you do with the two spiders hanging off the ends?',
  steps: [
    {
      back: 'Back to the square',
      text: 'Notice that the two spiders hanging off the square are the same colour as their neighbours. Fuse them!',
      examples: [example(...square, green, red)],
    },
    {
      back: 'Back to the square',
      text: 'See the spider hanging off the square? Fuse it with its neighbour. How many legs does it have now?',
      examples: eitherEnd(...square, green),
    },
    {
      back: 'Back to the square',
      text: 'Two corners only have two legs each. What happens if you double-click one of them?',
      examples: [example(...square)],
    },
    {
      back: 'Back to the triangle',
      text: 'Fuse the spiders of the same colour. You should start to recognise a rule we’ve seen before…',
      examples: [...eitherEnd(through, ['X','Z1','Z']), ...eitherEnd(through, ['X','Z1','Z'], green)],
    },
    {
      back: 'Back to the two wires',
      text: 'We’ve seen this one before! Draw a line across both wires to leg chop.',
      examples: [example(through, ['X','Z']), ...eitherEnd(through, ['X','Z'], ['Z','Z2'])],
    },
    {
      back: 'Back to the leg chop',
      text: 'Just one more fusion!',
      examples: eitherEnd(['i','X'], ['Z1','Z','o']),
    },
  ],
};

export const legChopHint = {
  after: 10,
  text: 'We want to pop a square, so where are the other two spiders? Try double-clicking the same wire twice. Put a green spider near the red one and a red spider near the green one.',
  steps: [
    {
      back: 'Back to the square',
      text: 'There’s our square! But two spiders are a leg short. Shake each of those spiders to split it. Leave both wires on the same half.',
      examples: [example(...square)],
    },
    {
      back: 'Back to the first split',
      text: 'One more spider needs a third leg. Give it a shake and split it the same way, with both wires on one half.',
      examples: eitherEnd(...square, green),
    },
    {
      back: 'Back to the square',
      text: 'All four corners have three legs now! Drag green onto green or red onto red to pop the square. Leave the little one-legged spiders alone for now.',
      examples: [example(...square, green, red)],
    },
    {
      back: 'Back to just after the pop',
      text: 'Remember the copy rule? Push either one-legged spider through its neighbour.',
      examples: [example(['i','Z','X','o'], ['Z','X1'], ['X','Z1'])],
    },
    {
      back: 'Back to the first copy',
      text: 'One of the copies is the same colour as its neighbour. Fuse those two first.',
      examples: eitherEnd(['i','Z','X1'], ['Z','Z1'], ['Z2','o']),
    },
    {
      back: 'Back to the fusion',
      text: 'One last copy! Push the one-legged spider through its neighbour.',
      examples: eitherEnd(['i','Z','X1'], ['Z2','o']),
    },
  ],
};
