import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { createGame, type GameState } from "../src/engine/game";
import { viewFor } from "../src/engine/view";
import { TeamBoard } from "../src/ui/Table";

const seats = ["You", "West", "Partner", "East"].map((name, i) => ({ name, kind: i === 0 ? ("you" as const) : ("bot" as const), connected: true }));

it.each([false, true])("a broken nil's tricks are left out of the partner's contract on the score board (blind: %s)", (blind) => {
  const state: GameState = { ...createGame({}, 7), phase: "playing", bids: [0, 3, 4, 5], blind: [blind, false, false, false], won: [2, 1, 3, 2] };
  const html = renderToStaticMarkup(createElement(TeamBoard, { view: viewFor(state, 0), seats, onOpen: () => {} }));
  const progress = [...html.matchAll(/class="team-progress"[^>]*>(.*?)<\/span>/g)].map((m) => m[1]);
  expect(progress).toEqual(["3/4", "3/8"]);
});
