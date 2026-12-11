// The Marketplace gallery as it was before 0.18.1 (builds from 0.5.1-era runs), kept here as FROZEN test fixtures.
// They are old specs on purpose: the regression tests check that every new renderer and validator feature leaves them
// drawing exactly as before (tests/unit/toolkit-regression.test.mjs, toolkit-spec.test.mjs, components.test.mjs...).
// The Marketplace itself no longer lists them (js/gallery.js is the 0.18 Sonnet apps). Do not regenerate or edit.
export const OLD_GALLERY = [
 {
  "key": "gen-workout-fresh",
  "generated": true,
  "preinstall": false,
  "run": {
   "date": "2026-12-06",
   "version": "0.5.1",
   "model": "claude-sonnet-5-5"
  },
  "spec": {
   "name": "Training Log",
   "icon": "🏋️",
   "color": "#2b8a3e",
   "description": "Log workouts as exercise cards with sets, rest timers and volume.",
   "minVersion": "0.5.0",
   "needs": [
    {
     "slot": "workouts",
     "label": "Workouts",
     "access": "delete",
     "flow": {
      "start": "started_at",
      "end": "ended_at",
      "screen": "active"
     },
     "columns": [
      {
       "key": "started_at",
       "kind": "datetime",
       "label": "Started"
      },
      {
       "key": "ended_at",
       "kind": "datetime",
       "label": "Finished"
      },
      {
       "key": "notes",
       "kind": "text",
       "label": "Notes"
      }
     ]
    },
    {
     "slot": "exercises",
     "label": "Exercises",
     "access": "delete",
     "flow": {
      "start": "started_at",
      "end": "done_at",
      "screen": null
     },
     "columns": [
      {
       "key": "workout",
       "kind": "ref",
       "to": "workouts",
       "label": "Workout"
      },
      {
       "key": "name",
       "kind": "text",
       "label": "Exercise"
      },
      {
       "key": "started_at",
       "kind": "datetime",
       "label": "Started"
      },
      {
       "key": "done_at",
       "kind": "datetime",
       "label": "Done"
      },
      {
       "key": "rest_at",
       "kind": "datetime",
       "label": "Rest started"
      }
     ]
    },
    {
     "slot": "sets",
     "label": "Sets",
     "access": "delete",
     "columns": [
      {
       "key": "workout",
       "kind": "ref",
       "to": "workouts",
       "label": "Workout"
      },
      {
       "key": "exercise",
       "kind": "ref",
       "to": "exercises",
       "label": "Exercise"
      },
      {
       "key": "weight",
       "kind": "number",
       "label": "Weight",
       "default": 20
      },
      {
       "key": "reps",
       "kind": "number",
       "whole": true,
       "label": "Reps",
       "default": 8
      },
      {
       "key": "done",
       "kind": "boolean",
       "label": "Done"
      },
      {
       "key": "at",
       "kind": "datetime",
       "label": "Logged"
      }
     ]
    }
   ],
   "tabs": [
    {
     "screen": "home",
     "label": "Training",
     "icon": "🏋️"
    },
    {
     "screen": "history",
     "label": "History",
     "icon": "🕘"
    },
    {
     "screen": "progress",
     "label": "Progress",
     "icon": "📈"
    }
   ],
   "screens": [
    {
     "id": "home",
     "title": "Training",
     "blocks": [
      {
       "type": "stats",
       "slot": "sets",
       "range": {
        "col": "at",
        "period": "week"
       },
       "items": [
        {
         "label": "Sets this week",
         "agg": "count"
        },
        {
         "label": "Best weight",
         "agg": "max",
         "col": "weight"
        }
       ]
      },
      {
       "type": "button",
       "label": "Start workout",
       "action": "start",
       "slot": "workouts",
       "style": "primary"
      },
      {
       "type": "list",
       "slot": "workouts",
       "title": "Recent workouts",
       "cols": {
        "title": "started_at",
        "subtitle": "notes"
       },
       "sort": {
        "col": "started_at",
        "dir": "desc"
       },
       "limit": 3,
       "open": "workout_detail"
      }
     ]
    },
    {
     "id": "active",
     "title": "Workout",
     "blocks": [
      {
       "type": "timer",
       "from": "started_at",
       "label": "Workout"
      },
      {
       "type": "stats",
       "slot": "sets",
       "scope": "open",
       "items": [
        {
         "label": "Sets",
         "agg": "count"
        },
        {
         "label": "Top weight",
         "agg": "max",
         "col": "weight"
        }
       ]
      },
      {
       "type": "collection",
       "slot": "exercises",
       "scope": "open",
       "title": "Exercises",
       "sort": {
        "col": "started_at",
        "dir": "asc"
       },
       "template": {
        "type": "card",
        "title": "$row.name",
        "badge": "$row.done_at",
        "subtitle": {
         "calc": "count",
         "of": "sets",
         "where": [
          {
           "col": "done",
           "op": "eq",
           "value": 1
          }
         ],
         "label": "sets done"
        },
        "value": {
         "calc": "volume",
         "of": "sets",
         "a": "weight",
         "b": "reps",
         "label": "volume"
        },
        "children": [
         {
          "type": "collection",
          "slot": "sets",
          "scope": "parent",
          "sort": {
           "col": "at",
           "dir": "asc"
          },
          "empty": "No sets yet",
          "template": {
           "type": "line",
           "children": [
            {
             "type": "stepper",
             "col": "weight",
             "label": "weight",
             "step": 2.5,
             "min": 0,
             "max": 999
            },
            {
             "type": "stepper",
             "col": "reps",
             "label": "reps",
             "step": 1,
             "min": 0,
             "max": 99
            },
            {
             "type": "toggle",
             "col": "done"
            }
           ]
          }
         },
         {
          "type": "action",
          "label": "+ Set",
          "op": "insert",
          "target": "sets",
          "style": "secondary",
          "set": {
           "workout": "$open",
           "exercise": "$parent",
           "weight": "$last.weight",
           "reps": "$last.reps",
           "done": 0,
           "at": "$now"
          },
          "when": {
           "col": "done_at",
           "op": "empty"
          }
         },
         {
          "type": "action",
          "label": "Rest",
          "op": "stamp",
          "target": "row",
          "cols": [
           "rest_at"
          ],
          "style": "secondary",
          "when": {
           "col": "done_at",
           "op": "empty"
          }
         },
         {
          "type": "timer",
          "from": "rest_at",
          "seconds": 90,
          "label": "Rest",
          "when": {
           "col": "done_at",
           "op": "empty"
          }
         },
         {
          "type": "action",
          "label": "Done",
          "op": "finish",
          "target": "row",
          "style": "secondary",
          "when": {
           "col": "done_at",
           "op": "empty"
          }
         },
         {
          "type": "action",
          "label": "Remove",
          "op": "delete",
          "target": "row",
          "style": "link"
         }
        ]
       }
      },
      {
       "type": "form",
       "slot": "exercises",
       "title": "Add an exercise",
       "submit": "Add exercise",
       "scope": "open",
       "fields": [
        {
         "col": "name",
         "label": "Exercise",
         "placeholder": "Squat",
         "suggest": true
        }
       ]
      },
      {
       "type": "button",
       "label": "Finish workout",
       "action": "finish",
       "slot": "workouts",
       "style": "primary"
      }
     ]
    },
    {
     "id": "history",
     "title": "History",
     "blocks": [
      {
       "type": "filter",
       "slot": "workouts",
       "col": "started_at",
       "periods": [
        "week",
        "month",
        "year",
        "all"
       ]
      },
      {
       "type": "list",
       "slot": "workouts",
       "title": "All workouts",
       "rule": true,
       "edit": true,
       "cols": {
        "title": "started_at",
        "subtitle": "notes"
       },
       "sort": {
        "col": "started_at",
        "dir": "desc"
       },
       "limit": 50,
       "open": "workout_detail"
      }
     ]
    },
    {
     "id": "progress",
     "title": "Progress",
     "blocks": [
      {
       "type": "filter",
       "slot": "sets",
       "col": "at",
       "periods": [
        "month",
        "year",
        "all"
       ]
      },
      {
       "type": "chart",
       "slot": "sets",
       "title": "Weight over time",
       "kind": "line",
       "x": "at",
       "y": "weight"
      },
      {
       "type": "chart",
       "slot": "exercises",
       "title": "Exercises done",
       "kind": "bar",
       "x": "name",
       "groupBy": "value",
       "agg": "count"
      }
     ]
    },
    {
     "id": "workout_detail",
     "title": "Workout",
     "blocks": [
      {
       "type": "stats",
       "slot": "sets",
       "scope": "row",
       "items": [
        {
         "label": "Sets",
         "agg": "count"
        },
        {
         "label": "Top weight",
         "agg": "max",
         "col": "weight"
        }
       ]
      },
      {
       "type": "collection",
       "slot": "exercises",
       "scope": "row",
       "title": "Exercises",
       "sort": {
        "col": "started_at",
        "dir": "asc"
       },
       "template": {
        "type": "card",
        "title": "$row.name",
        "value": {
         "calc": "volume",
         "of": "sets",
         "a": "weight",
         "b": "reps",
         "label": "volume"
        },
        "children": [
         {
          "type": "collection",
          "slot": "sets",
          "scope": "parent",
          "sort": {
           "col": "at",
           "dir": "asc"
          },
          "template": {
           "type": "line",
           "title": "$row.weight",
           "value": "$row.reps"
          }
         }
        ]
       }
      }
     ]
    }
   ]
  },
  "chat": [
   {
    "role": "user",
    "text": "Build me a workout tracker"
   },
   {
    "role": "agent",
    "text": "Built Training Log: start a workout, add each exercise as a card, tick off sets and tap + Set to repeat the last one, then finish. I assumed you train in sessions of 2-5 exercises with weight and reps and no units, plus a 90 second rest timer; tell me if you want something different."
   }
  ]
 },
 {
  "key": "gen-workout-v4-edit",
  "generated": true,
  "preinstall": false,
  "run": {
   "date": "2026-12-06",
   "version": "0.5.1",
   "model": "claude-sonnet-5-5"
  },
  "spec": {
   "name": "Training Log",
   "icon": "🏋️",
   "color": "#2b8a3e",
   "description": "Log workouts as exercise cards with sets, rest timers and volume.",
   "minVersion": "0.5.0",
   "needs": [
    {
     "slot": "workouts",
     "label": "Workouts",
     "access": "delete",
     "flow": {
      "start": "started_at",
      "end": "ended_at",
      "screen": "active"
     },
     "columns": [
      {
       "key": "started_at",
       "kind": "datetime",
       "label": "Started"
      },
      {
       "key": "ended_at",
       "kind": "datetime",
       "label": "Finished"
      },
      {
       "key": "notes",
       "kind": "text",
       "label": "Notes"
      }
     ]
    },
    {
     "slot": "exercises",
     "label": "Exercises",
     "access": "delete",
     "flow": {
      "start": "started_at",
      "end": "done_at",
      "screen": null
     },
     "columns": [
      {
       "key": "workout",
       "kind": "ref",
       "to": "workouts",
       "label": "Workout"
      },
      {
       "key": "name",
       "kind": "text",
       "label": "Exercise"
      },
      {
       "key": "kind",
       "kind": "choice",
       "label": "Type",
       "options": [
        "Strength",
        "Cardio"
       ],
       "default": "Strength"
      },
      {
       "key": "started_at",
       "kind": "datetime",
       "label": "Started"
      },
      {
       "key": "done_at",
       "kind": "datetime",
       "label": "Done"
      },
      {
       "key": "rest_at",
       "kind": "datetime",
       "label": "Rest started"
      }
     ]
    },
    {
     "slot": "sets",
     "label": "Sets",
     "access": "delete",
     "columns": [
      {
       "key": "workout",
       "kind": "ref",
       "to": "workouts",
       "label": "Workout"
      },
      {
       "key": "exercise",
       "kind": "ref",
       "to": "exercises",
       "label": "Exercise"
      },
      {
       "key": "weight",
       "kind": "number",
       "label": "Weight",
       "default": 20
      },
      {
       "key": "reps",
       "kind": "number",
       "whole": true,
       "label": "Reps",
       "default": 8
      },
      {
       "key": "minutes",
       "kind": "number",
       "label": "Minutes",
       "default": 10
      },
      {
       "key": "distance",
       "kind": "number",
       "label": "Distance",
       "default": 1
      },
      {
       "key": "done",
       "kind": "boolean",
       "label": "Done"
      },
      {
       "key": "at",
       "kind": "datetime",
       "label": "Logged"
      }
     ]
    }
   ],
   "tabs": [
    {
     "screen": "home",
     "label": "Training",
     "icon": "🏋️"
    },
    {
     "screen": "history",
     "label": "History",
     "icon": "🕘"
    },
    {
     "screen": "progress",
     "label": "Progress",
     "icon": "📈"
    }
   ],
   "screens": [
    {
     "id": "home",
     "title": "Training",
     "blocks": [
      {
       "type": "stats",
       "slot": "sets",
       "range": {
        "col": "at",
        "period": "week"
       },
       "items": [
        {
         "label": "Sets this week",
         "agg": "count"
        },
        {
         "label": "Best weight",
         "agg": "max",
         "col": "weight"
        }
       ]
      },
      {
       "type": "button",
       "label": "Start workout",
       "action": "start",
       "slot": "workouts",
       "style": "primary"
      },
      {
       "type": "list",
       "slot": "workouts",
       "title": "Recent workouts",
       "cols": {
        "title": "started_at",
        "subtitle": "notes"
       },
       "sort": {
        "col": "started_at",
        "dir": "desc"
       },
       "limit": 3,
       "open": "workout_detail"
      }
     ]
    },
    {
     "id": "active",
     "title": "Workout",
     "blocks": [
      {
       "type": "timer",
       "from": "started_at",
       "label": "Workout"
      },
      {
       "type": "stats",
       "slot": "sets",
       "scope": "open",
       "items": [
        {
         "label": "Sets",
         "agg": "count"
        },
        {
         "label": "Top weight",
         "agg": "max",
         "col": "weight"
        }
       ]
      },
      {
       "type": "collection",
       "slot": "exercises",
       "scope": "open",
       "title": "Exercises",
       "sort": {
        "col": "started_at",
        "dir": "asc"
       },
       "template": {
        "type": "card",
        "title": "$row.name",
        "badge": "$row.kind",
        "subtitle": {
         "calc": "count",
         "of": "sets",
         "where": [
          {
           "col": "done",
           "op": "eq",
           "value": 1
          }
         ],
         "label": "done"
        },
        "value": {
         "calc": "volume",
         "of": "sets",
         "a": "weight",
         "b": "reps",
         "label": "volume"
        },
        "children": [
         {
          "type": "collection",
          "slot": "sets",
          "scope": "parent",
          "sort": {
           "col": "at",
           "dir": "asc"
          },
          "empty": "No sets yet",
          "when": {
           "col": "kind",
           "op": "eq",
           "value": "Strength"
          },
          "template": {
           "type": "line",
           "children": [
            {
             "type": "stepper",
             "col": "weight",
             "label": "weight",
             "step": 2.5,
             "min": 0,
             "max": 999
            },
            {
             "type": "stepper",
             "col": "reps",
             "label": "reps",
             "step": 1,
             "min": 0,
             "max": 99
            },
            {
             "type": "toggle",
             "col": "done"
            }
           ]
          }
         },
         {
          "type": "collection",
          "slot": "sets",
          "scope": "parent",
          "sort": {
           "col": "at",
           "dir": "asc"
          },
          "empty": "No intervals yet",
          "when": {
           "col": "kind",
           "op": "eq",
           "value": "Cardio"
          },
          "template": {
           "type": "line",
           "children": [
            {
             "type": "stepper",
             "col": "minutes",
             "label": "min",
             "step": 1,
             "min": 0,
             "max": 600
            },
            {
             "type": "stepper",
             "col": "distance",
             "label": "km",
             "step": 0.5,
             "min": 0,
             "max": 500
            },
            {
             "type": "toggle",
             "col": "done"
            }
           ]
          }
         },
         {
          "type": "action",
          "label": "+ Set",
          "op": "insert",
          "target": "sets",
          "style": "secondary",
          "set": {
           "workout": "$open",
           "exercise": "$parent",
           "weight": "$last.weight",
           "reps": "$last.reps",
           "done": 0,
           "at": "$now"
          },
          "when": {
           "col": "kind",
           "op": "eq",
           "value": "Strength"
          }
         },
         {
          "type": "action",
          "label": "+ Interval",
          "op": "insert",
          "target": "sets",
          "style": "secondary",
          "set": {
           "workout": "$open",
           "exercise": "$parent",
           "minutes": "$last.minutes",
           "distance": "$last.distance",
           "done": 0,
           "at": "$now"
          },
          "when": {
           "col": "kind",
           "op": "eq",
           "value": "Cardio"
          }
         },
         {
          "type": "line",
          "when": {
           "col": "kind",
           "op": "eq",
           "value": "Strength"
          },
          "children": [
           {
            "type": "action",
            "label": "Rest",
            "op": "stamp",
            "target": "row",
            "cols": [
             "rest_at"
            ],
            "style": "secondary"
           },
           {
            "type": "timer",
            "from": "rest_at",
            "seconds": 90,
            "label": "Rest"
           }
          ]
         },
         {
          "type": "line",
          "children": [
           {
            "type": "action",
            "label": "Done",
            "op": "finish",
            "target": "row",
            "style": "secondary",
            "when": {
             "col": "done_at",
             "op": "empty"
            }
           },
           {
            "type": "action",
            "label": "Remove",
            "op": "delete",
            "target": "row",
            "style": "link"
           }
          ]
         }
        ]
       }
      },
      {
       "type": "form",
       "slot": "exercises",
       "title": "Add an exercise or cardio",
       "submit": "Add",
       "scope": "open",
       "fields": [
        {
         "col": "name",
         "label": "Name",
         "placeholder": "Squat or Rowing",
         "suggest": true
        },
        {
         "col": "kind",
         "label": "Type"
        }
       ]
      },
      {
       "type": "button",
       "label": "Finish workout",
       "action": "finish",
       "slot": "workouts",
       "style": "primary"
      }
     ]
    },
    {
     "id": "history",
     "title": "History",
     "blocks": [
      {
       "type": "filter",
       "slot": "workouts",
       "col": "started_at",
       "periods": [
        "week",
        "month",
        "year",
        "all"
       ]
      },
      {
       "type": "list",
       "slot": "workouts",
       "title": "All workouts",
       "rule": true,
       "edit": true,
       "cols": {
        "title": "started_at",
        "subtitle": "notes"
       },
       "sort": {
        "col": "started_at",
        "dir": "desc"
       },
       "limit": 50,
       "open": "workout_detail"
      }
     ]
    },
    {
     "id": "progress",
     "title": "Progress",
     "blocks": [
      {
       "type": "filter",
       "slot": "sets",
       "col": "at",
       "periods": [
        "month",
        "year",
        "all"
       ]
      },
      {
       "type": "chart",
       "slot": "sets",
       "title": "Weight over time",
       "kind": "line",
       "x": "at",
       "y": "weight"
      },
      {
       "type": "chart",
       "slot": "exercises",
       "title": "Exercises done",
       "kind": "bar",
       "x": "name",
       "groupBy": "value",
       "agg": "count"
      }
     ]
    },
    {
     "id": "workout_detail",
     "title": "Workout",
     "blocks": [
      {
       "type": "stats",
       "slot": "sets",
       "scope": "row",
       "items": [
        {
         "label": "Sets",
         "agg": "count"
        },
        {
         "label": "Top weight",
         "agg": "max",
         "col": "weight"
        }
       ]
      },
      {
       "type": "collection",
       "slot": "exercises",
       "scope": "row",
       "title": "Exercises",
       "sort": {
        "col": "started_at",
        "dir": "asc"
       },
       "template": {
        "type": "card",
        "title": "$row.name",
        "badge": "$row.kind",
        "value": {
         "calc": "volume",
         "of": "sets",
         "a": "weight",
         "b": "reps",
         "label": "volume"
        },
        "children": [
         {
          "type": "collection",
          "slot": "sets",
          "scope": "parent",
          "sort": {
           "col": "at",
           "dir": "asc"
          },
          "template": {
           "type": "line",
           "title": "$row.weight",
           "value": "$row.reps"
          }
         }
        ]
       }
      }
     ]
    }
   ]
  },
  "chat": [
   {
    "role": "user",
    "text": "Make each workout technique or cardio during an a workout into an active workout card then you can add a new rep to with a button to show that rep is competed, if you can't do this be clear about why and what's stopping you, or what abilities or ui features you need. I can request the dev"
   },
   {
    "role": "agent",
    "text": "I added a Strength or Cardio choice to each exercise, so every technique or cardio activity becomes its own card. Strength cards show weight and reps, and cardio cards show minutes and distance. Tap + Set (or + Interval for cardio) to add a new line, then tick it to mark it completed. To stay within the card limit I put Rest, Done and Remove into compact rows. I assumed strength lines are sets of weight and reps and cardio lines are timed intervals."
   }
  ]
 },
 {
  "key": "gen-packing",
  "generated": true,
  "preinstall": false,
  "run": {
   "date": "2026-12-06",
   "version": "0.5.1",
   "model": "claude-sonnet-5-5"
  },
  "spec": {
   "name": "Packing List",
   "icon": "🧳",
   "color": "#1c7ed6",
   "description": "Add items, tick them off as you pack and see what is left.",
   "minVersion": "0.5.0",
   "needs": [
    {
     "slot": "items",
     "label": "Packing items",
     "access": "delete",
     "columns": [
      {
       "key": "name",
       "kind": "text",
       "label": "Item"
      },
      {
       "key": "category",
       "kind": "choice",
       "label": "Category",
       "options": [
        "Clothes",
        "Toiletries",
        "Documents",
        "Electronics",
        "Other"
       ]
      },
      {
       "key": "qty",
       "kind": "number",
       "label": "Quantity",
       "whole": true,
       "default": 1
      },
      {
       "key": "packed",
       "kind": "boolean",
       "label": "Packed"
      }
     ]
    }
   ],
   "screens": [
    {
     "id": "home",
     "title": "Packing List",
     "blocks": [
      {
       "type": "stats",
       "slot": "items",
       "title": "Still to pack",
       "where": [
        {
         "col": "packed",
         "op": "eq",
         "value": 0
        }
       ],
       "items": [
        {
         "label": "Left to pack",
         "agg": "count"
        }
       ]
      },
      {
       "type": "stats",
       "slot": "items",
       "title": "Already packed",
       "where": [
        {
         "col": "packed",
         "op": "eq",
         "value": 1
        }
       ],
       "items": [
        {
         "label": "Packed",
         "agg": "count"
        }
       ]
      },
      {
       "type": "collection",
       "slot": "items",
       "sort": {
        "col": "category",
        "dir": "asc"
       },
       "groupBy": "category",
       "empty": "Nothing on the list yet",
       "template": {
        "type": "line",
        "title": "$row.name",
        "value": "$row.qty",
        "children": [
         {
          "type": "toggle",
          "col": "packed"
         },
         {
          "type": "action",
          "label": "Remove",
          "op": "delete",
          "target": "row",
          "style": "link"
         }
        ]
       }
      },
      {
       "type": "form",
       "slot": "items",
       "title": "Add an item",
       "submit": "Add item",
       "fields": [
        {
         "col": "name",
         "label": "Item",
         "placeholder": "Passport"
        },
        {
         "col": "category",
         "label": "Category"
        },
        {
         "col": "qty",
         "label": "Quantity",
         "control": "stepper",
         "min": 1,
         "max": 99,
         "step": 1,
         "optional": true
        }
       ]
      }
     ]
    }
   ]
  },
  "chat": [
   {
    "role": "user",
    "text": "packing list for my trip"
   },
   {
    "role": "agent",
    "text": "I built a Packing List: add items with a category and quantity, tick each one off with a single tap, and see how many are left at the top. I assumed one trip with a single list and categories like Clothes, Toiletries and Documents; tell me if you want different categories or several trips."
   }
  ]
 },
 {
  "key": "gen-reading",
  "generated": true,
  "preinstall": false,
  "run": {
   "date": "2026-12-06",
   "version": "0.5.1",
   "model": "claude-sonnet-5-5"
  },
  "spec": {
   "name": "Reading List",
   "icon": "📚",
   "color": "#8b5e34",
   "description": "Keep your books, your reading queue and what you finished.",
   "minVersion": "0.5.0",
   "needs": [
    {
     "slot": "books",
     "label": "Books",
     "access": "delete",
     "columns": [
      {
       "key": "title",
       "kind": "text",
       "label": "Title"
      },
      {
       "key": "author",
       "kind": "text",
       "label": "Author"
      },
      {
       "key": "status",
       "kind": "choice",
       "label": "Status",
       "options": [
        "Want to read",
        "Reading",
        "Finished"
       ],
       "default": "Want to read"
      },
      {
       "key": "rating",
       "kind": "number",
       "label": "Rating",
       "format": "stars",
       "whole": true
      },
      {
       "key": "finished_at",
       "kind": "datetime",
       "label": "Finished on"
      },
      {
       "key": "notes",
       "kind": "text",
       "label": "Notes"
      },
      {
       "key": "position",
       "kind": "number",
       "label": "Queue position",
       "whole": true
      },
      {
       "key": "pages_read",
       "kind": "number",
       "label": "Pages read",
       "whole": true,
       "default": 0
      },
      {
       "key": "finished",
       "kind": "boolean",
       "label": "Finished"
      }
     ]
    }
   ],
   "tabs": [
    {
     "screen": "home",
     "label": "Reading",
     "icon": "📖"
    },
    {
     "screen": "library",
     "label": "Library",
     "icon": "📚"
    },
    {
     "screen": "stats",
     "label": "Stats",
     "icon": "📊"
    }
   ],
   "screens": [
    {
     "id": "home",
     "title": "Reading",
     "blocks": [
      {
       "type": "stats",
       "slot": "books",
       "items": [
        {
         "label": "Books",
         "agg": "count"
        },
        {
         "label": "Average rating",
         "agg": "avg",
         "col": "rating"
        }
       ]
      },
      {
       "type": "button",
       "label": "Add a book",
       "to": "add",
       "style": "primary"
      },
      {
       "type": "collection",
       "slot": "books",
       "sort": {
        "col": "title",
        "dir": "asc"
       },
       "where": [
        {
         "col": "status",
         "op": "eq",
         "value": "Reading"
        }
       ],
       "limit": 20,
       "empty": "Nothing in progress. Start a book from your queue.",
       "template": {
        "type": "card",
        "title": "$row.title",
        "subtitle": "$row.author",
        "children": [
         {
          "type": "stepper",
          "col": "pages_read",
          "label": "pages read",
          "step": 10,
          "min": 0,
          "max": 5000
         },
         {
          "type": "toggle",
          "col": "finished"
         },
         {
          "type": "action",
          "label": "Finished",
          "op": "stamp",
          "target": "row",
          "cols": [
           "finished_at"
          ],
          "style": "secondary",
          "when": {
           "col": "finished_at",
           "op": "empty"
          }
         },
         {
          "type": "action",
          "label": "Remove",
          "op": "delete",
          "target": "row",
          "style": "link",
          "confirm": true
         }
        ]
       }
      },
      {
       "type": "list",
       "slot": "books",
       "title": "Want to read (drag to reorder)",
       "cols": {
        "title": "title",
        "subtitle": "author"
       },
       "filter": {
        "col": "status",
        "value": "Want to read"
       },
       "limit": 50,
       "reorder": "position"
      }
     ]
    },
    {
     "id": "add",
     "title": "Add a book",
     "blocks": [
      {
       "type": "form",
       "slot": "books",
       "title": "New book",
       "submit": "Save book",
       "then": "back",
       "fields": [
        {
         "col": "title",
         "label": "Title",
         "placeholder": "Title"
        },
        {
         "col": "author",
         "label": "Author",
         "placeholder": "Author",
         "suggest": true
        },
        {
         "col": "status",
         "label": "Status"
        },
        {
         "col": "rating",
         "label": "Rating",
         "control": "rating",
         "optional": true
        },
        {
         "col": "finished_at",
         "label": "Finished on",
         "optional": true
        },
        {
         "col": "notes",
         "label": "Notes",
         "optional": true
        }
       ]
      }
     ]
    },
    {
     "id": "library",
     "title": "Library",
     "blocks": [
      {
       "type": "search",
       "slot": "books",
       "cols": [
        "title",
        "author"
       ],
       "placeholder": "Search title or author"
      },
      {
       "type": "filter",
       "slot": "books",
       "col": "status"
      },
      {
       "type": "list",
       "slot": "books",
       "title": "All books",
       "cols": {
        "title": "title",
        "subtitle": "author",
        "value": "rating"
       },
       "sort": {
        "col": "title",
        "dir": "asc"
       },
       "limit": 100,
       "rule": true,
       "edit": true
      }
     ]
    },
    {
     "id": "stats",
     "title": "Stats",
     "blocks": [
      {
       "type": "filter",
       "slot": "books",
       "col": "finished_at",
       "periods": [
        "year",
        "last90",
        "all"
       ]
      },
      {
       "type": "stats",
       "slot": "books",
       "items": [
        {
         "label": "Books",
         "agg": "count"
        },
        {
         "label": "Average rating",
         "agg": "avg",
         "col": "rating"
        },
        {
         "label": "Best rating",
         "agg": "max",
         "col": "rating"
        }
       ]
      },
      {
       "type": "chart",
       "slot": "books",
       "title": "Finished by month",
       "kind": "bar",
       "x": "finished_at",
       "groupBy": "month",
       "agg": "count"
      },
      {
       "type": "chart",
       "slot": "books",
       "title": "Rating by status",
       "kind": "bar",
       "x": "status",
       "y": "rating",
       "groupBy": "value",
       "agg": "avg"
      }
     ]
    }
   ]
  },
  "chat": [
   {
    "role": "user",
    "text": "something for the books I read"
   },
   {
    "role": "agent",
    "text": "I built Reading List: a Reading tab with the books you're on (page stepper, finished button) and a draggable want-to-read queue, a searchable Library, and a Stats tab with books finished by month and ratings by status. I assumed one row per book with a status of Want to read, Reading or Finished, and star ratings out of 5; tell me if you want anything changed."
   }
  ]
 },
 {
  "key": "gen-stock-whatif",
  "generated": true,
  "preinstall": false,
  "run": {
   "date": "2026-12-06",
   "version": "0.5.1",
   "model": "claude-sonnet-5-5"
  },
  "spec": {
   "name": "What If",
   "icon": "📈",
   "color": "#1c7ed6",
   "description": "Instantly work out what a stock move would do to your money.",
   "minVersion": "0.5.1",
   "needs": [
    {
     "slot": "scenarios",
     "label": "Saved scenarios",
     "access": "delete",
     "columns": [
      {
       "key": "buy_price",
       "kind": "number",
       "label": "Buy price",
       "format": "currency"
      },
      {
       "key": "shares",
       "kind": "number",
       "label": "Shares"
      },
      {
       "key": "change",
       "kind": "number",
       "label": "Change %"
      },
      {
       "key": "final_value",
       "kind": "number",
       "label": "Final value",
       "format": "currency"
      },
      {
       "key": "profit",
       "kind": "number",
       "label": "Profit",
       "format": "currency"
      },
      {
       "key": "saved_at",
       "kind": "datetime",
       "label": "Saved"
      }
     ]
    }
   ],
   "screens": [
    {
     "id": "home",
     "title": "Stock What If",
     "blocks": [
      {
       "type": "calculator",
       "title": "What if...",
       "inputs": [
        {
         "key": "buy",
         "label": "Buy price per share",
         "kind": "currency",
         "default": 100,
         "min": 0,
         "step": 1
        },
        {
         "key": "shares",
         "label": "Shares",
         "kind": "number",
         "default": 10,
         "min": 0,
         "step": 1
        },
        {
         "key": "gain",
         "label": "Price change",
         "kind": "percent",
         "default": 50,
         "min": -100,
         "max": 1000,
         "step": 1,
         "control": "slider"
        },
        {
         "key": "fee",
         "label": "Fees (total)",
         "kind": "currency",
         "default": 0,
         "min": 0,
         "step": 1
        }
       ],
       "outputs": [
        {
         "key": "cost",
         "label": "Amount invested",
         "expr": "buy * shares + fee",
         "format": "currency"
        },
        {
         "key": "newprice",
         "label": "New price per share",
         "expr": "buy * (1 + gain / 100)",
         "format": "currency"
        },
        {
         "key": "value",
         "label": "Value after the move",
         "expr": "newprice * shares - fee",
         "format": "currency",
         "big": true
        },
        {
         "key": "profit",
         "label": "Profit or loss",
         "expr": "value - cost + fee",
         "format": "currency",
         "big": true,
         "note": "Before fees are counted twice: fees are taken off the final value only."
        },
        {
         "label": "Return on money invested",
         "expr": "(value - buy * shares) / (buy * shares) * 100",
         "format": "percent"
        }
       ],
       "save": {
        "slot": "scenarios",
        "label": "Save scenario",
        "cols": {
         "buy": "buy_price",
         "shares": "shares",
         "gain": "change",
         "value": "final_value",
         "profit": "profit"
        },
        "stamp": "saved_at"
       }
      },
      {
       "type": "list",
       "slot": "scenarios",
       "title": "Saved scenarios",
       "cols": {
        "title": "profit",
        "subtitle": "change",
        "value": "final_value"
       },
       "sort": {
        "col": "saved_at",
        "dir": "desc"
       },
       "limit": 20,
       "edit": true
      }
     ]
    }
   ]
  },
  "chat": [
   {
    "role": "user",
    "text": "an app to simply calculate stock what ifs"
   },
   {
    "role": "agent",
    "text": "Built What If: enter a buy price, number of shares and a percent change, and it shows the new value, profit or loss and the new price right away. Tap Save to keep a scenario in the list below the calculator. I assumed one stock at a time, a single percent move and an optional flat fee; tell me if you want a sell price instead of a percent."
   }
  ]
 },
 {
  "key": "gen-bill-split",
  "generated": true,
  "preinstall": false,
  "run": {
   "date": "2026-12-06",
   "version": "0.5.1",
   "model": "claude-sonnet-5-5"
  },
  "spec": {
   "name": "Bill Splitter",
   "icon": "🍽️",
   "color": "#e8590c",
   "description": "Split a dinner bill and tip evenly between friends.",
   "minVersion": "0.5.1",
   "needs": [
    {
     "slot": "splits",
     "label": "Saved splits",
     "access": "delete",
     "columns": [
      {
       "key": "bill",
       "kind": "number",
       "label": "Bill",
       "format": "currency"
      },
      {
       "key": "tip_percent",
       "kind": "number",
       "label": "Tip %"
      },
      {
       "key": "people",
       "kind": "number",
       "label": "People",
       "whole": true
      },
      {
       "key": "per_person",
       "kind": "number",
       "label": "Per person",
       "format": "currency"
      },
      {
       "key": "saved_at",
       "kind": "datetime",
       "label": "Saved"
      }
     ]
    }
   ],
   "screens": [
    {
     "id": "home",
     "title": "Split the bill",
     "blocks": [
      {
       "type": "calculator",
       "title": "Dinner split",
       "inputs": [
        {
         "key": "bill",
         "label": "Bill",
         "kind": "currency",
         "default": 120,
         "min": 0,
         "step": 1,
         "control": "field"
        },
        {
         "key": "tip",
         "label": "Tip",
         "kind": "percent",
         "default": 18,
         "min": 0,
         "max": 50,
         "step": 1,
         "control": "slider"
        },
        {
         "key": "people",
         "label": "People",
         "kind": "whole",
         "default": 4,
         "min": 1,
         "max": 30,
         "step": 1,
         "control": "stepper"
        }
       ],
       "outputs": [
        {
         "key": "tipamt",
         "label": "Tip",
         "expr": "bill * tip / 100",
         "format": "currency"
        },
        {
         "key": "total",
         "label": "Total with tip",
         "expr": "bill + tipamt",
         "format": "currency"
        },
        {
         "key": "per_person",
         "label": "Each person pays",
         "expr": "total / people",
         "format": "currency",
         "big": true,
         "note": "Bill plus tip, divided evenly"
        },
        {
         "key": "tip_each",
         "label": "Tip each",
         "expr": "tipamt / people",
         "format": "currency"
        }
       ],
       "save": {
        "slot": "splits",
        "label": "Save this split",
        "cols": {
         "bill": "bill",
         "tip": "tip_percent",
         "people": "people",
         "per_person": "per_person"
        },
        "stamp": "saved_at"
       }
      },
      {
       "type": "list",
       "slot": "splits",
       "title": "Saved splits",
       "cols": {
        "title": "per_person",
        "subtitle": "saved_at",
        "value": "bill"
       },
       "sort": {
        "col": "saved_at",
        "dir": "desc"
       },
       "limit": 10,
       "edit": true
      }
     ]
    }
   ]
  },
  "chat": [
   {
    "role": "user",
    "text": "split a dinner bill with friends, with tip"
   },
   {
    "role": "agent",
    "text": "Built Bill Splitter: type the bill, tip percent and number of people, and each person's share updates live, with a tip slider to nudge. I assumed an even split with the tip on the whole bill; the numbers shown are just examples, and you can save a split to look back on. Tell me if you want tax or uneven shares handled differently."
   }
  ]
 },
 {
  "key": "gen-wedding-guests",
  "generated": true,
  "preinstall": false,
  "run": {
   "date": "2026-12-06",
   "version": "0.5.1",
   "model": "claude-sonnet-5-5"
  },
  "spec": {
   "name": "Guest List",
   "icon": "💍",
   "color": "#c2255c",
   "description": "Keep your wedding guests, RSVPs and headcount in one place.",
   "minVersion": "0.5.0",
   "needs": [
    {
     "slot": "guests",
     "label": "Guests",
     "access": "delete",
     "columns": [
      {
       "key": "name",
       "kind": "text",
       "label": "Name"
      },
      {
       "key": "side",
       "kind": "choice",
       "label": "Side",
       "options": [
        "Partner 1",
        "Partner 2",
        "Both"
       ],
       "default": "Both"
      },
      {
       "key": "grp",
       "kind": "choice",
       "label": "Group",
       "options": [
        "Family",
        "Friends",
        "Work",
        "Other"
       ]
      },
      {
       "key": "status",
       "kind": "choice",
       "label": "RSVP",
       "options": [
        "Invited",
        "Yes",
        "No",
        "Maybe"
       ],
       "default": "Invited"
      },
      {
       "key": "party",
       "kind": "number",
       "label": "People in party",
       "whole": true,
       "default": 1
      },
      {
       "key": "meal",
       "kind": "choice",
       "label": "Meal",
       "options": [
        "Meat",
        "Fish",
        "Vegetarian",
        "Vegan",
        "Kids"
       ]
      },
      {
       "key": "notes",
       "kind": "text",
       "label": "Notes"
      }
     ]
    }
   ],
   "screens": [
    {
     "id": "home",
     "title": "Guest List",
     "blocks": [
      {
       "type": "stats",
       "slot": "guests",
       "title": "Headcount",
       "items": [
        {
         "label": "Invitations",
         "agg": "count"
        },
        {
         "label": "Invited people",
         "agg": "sum",
         "col": "party"
        }
       ]
      },
      {
       "type": "stats",
       "slot": "guests",
       "title": "Confirmed",
       "where": [
        {
         "col": "status",
         "op": "eq",
         "value": "Yes"
        }
       ],
       "items": [
        {
         "label": "Coming",
         "agg": "sum",
         "col": "party"
        }
       ]
      },
      {
       "type": "button",
       "label": "Add guest",
       "to": "add",
       "style": "primary"
      },
      {
       "type": "search",
       "slot": "guests",
       "cols": [
        "name",
        "notes"
       ],
       "placeholder": "Find a guest"
      },
      {
       "type": "filter",
       "slot": "guests",
       "col": "status"
      },
      {
       "type": "list",
       "slot": "guests",
       "title": "Guests",
       "cols": {
        "title": "name",
        "subtitle": "status",
        "value": "party"
       },
       "sort": {
        "col": "name",
        "dir": "asc"
       },
       "limit": 200,
       "rule": true,
       "edit": true,
       "share": {
        "line": "{name} · {status} · {party}",
        "title": "Guest list"
       }
      }
     ]
    },
    {
     "id": "add",
     "title": "Add guest",
     "blocks": [
      {
       "type": "form",
       "slot": "guests",
       "title": "New guest",
       "submit": "Save guest",
       "then": "home",
       "fields": [
        {
         "col": "name",
         "label": "Name",
         "placeholder": "Name or family"
        },
        {
         "col": "side",
         "label": "Side"
        },
        {
         "col": "grp",
         "label": "Group",
         "optional": true
        },
        {
         "col": "status",
         "label": "RSVP"
        },
        {
         "col": "party",
         "label": "People in party",
         "control": "stepper",
         "min": 1,
         "max": 20,
         "step": 1
        },
        {
         "col": "meal",
         "label": "Meal",
         "optional": true
        },
        {
         "col": "notes",
         "label": "Notes",
         "optional": true
        }
       ]
      }
     ]
    }
   ]
  },
  "chat": [
   {
    "role": "user",
    "text": "plan my wedding guest list"
   },
   {
    "role": "agent",
    "text": "Built Guest List: home shows how many people are coming, a progress bar of replies, search, and every guest, and the Add guest button opens a short form. I assumed each entry is one invitation (a person or a party) with a side, an RSVP status, a party size and a meal choice; tell me if you want different groups or meal options.\n\n\n\nCorrection: the stats block cannot use \"where\" in the way I wrote it for the \"Coming\" item, because \"where\" applies to the whole block, not a single item. Here is the fixed spec:\n\n```json\n{\"name\":\"Guest List\",\"icon\":\"💍\",\"color\":\"#c2255c\",\"description\":\"Keep your wedding guests, RSVPs and headcount in one place.\",\"minVersion\":\"0.5.0\",\"needs\":[{\"slot\":\"guests\",\"label\":\"Guests\",\"access\":\"delete\",\"columns\":[{\"key\":\"name\",\"kind\":\"text\",\"label\":\"Name\"},{\"key\":\"side\",\"kind\":\"choice\",\"label\":\"Side\",\"options\":[\"Partner 1\",\"Partner 2\",\"Both\"],\"default\":\"Both\"},{\"key\":\"grp\",\"kind\":\"choice\",\"label\":\"Group\",\"options\":[\"Family\",\"Friends\",\"Work\",\"Other\"]},{\"key\":\"status\",\"kind\":\"choice\",\"label\":\"RSVP\",\"options\":[\"Invited\",\"Yes\",\"No\",\"Maybe\"],\"default\":\"Invited\"},{\"key\":\"party\",\"kind\":\"number\",\"label\":\"People in party\",\"whole\":true,\"default\":1},{\"key\":\"meal\",\"kind\":\"choice\",\"label\":\"Meal\",\"options\":[\"Meat\",\"Fish\",\"Vegetarian\",\"Vegan\",\"Kids\"]},{\"key\":\"notes\",\"kind\":\"text\",\"label\":\"Notes\"}]}],\"screens\":[{\"id\":\"home\",\"title\":\"Guest List\",\"blocks\":[{\"type\":\"stats\",\"slot\":\"guests\",\"title\":\"Confirmed\",\"where\":[{\"col\":\"status\",\"op\":\"eq\",\"value\":\"Yes\"}],\"items\":[{\"label\":\"Parties yes\",\"agg\":\"count\"},{\"label\":\"People coming\",\"agg\":\"sum\",\"col\":\"party\"}]},{\"type\":\"stats\",\"slot\":\"guests\",\"title\":\"Everyone invited\",\"items\":[{\"label\":\"Invitations\",\"agg\":\"count\"},{\"label\":\"People invited\",\"agg\":\"sum\",\"col\":\"party\"}]},{\"type\":\"button\",\"label\":\"Add guest\",\"to\":\"add\",\"style\":\"primary\"},{\"type\":\"search\",\"slot\":\"guests\",\"cols\":[\"name\",\"notes\"],\"placeholder\":\"Find a guest\"},{\"type\":\"filter\",\"slot\":\"guests\",\"col\":\"status\"},{\"type\":\"list\",\"slot\":\"guests\",\"title\":\"Guests\",\"cols\":{\"title\":\"name\",\"subtitle\":\"status\",\"value\":\"party\"},\"sort\":{\"col\":\"name\",\"dir\":\"asc\"},\"limit\":200,\"rule\":true,\"edit\":true,\"share\":{\"line\":\"{name} · {status} · {party}\",\"title\":\"Guest list\"}}]},{\"id\":\"add\",\"title\":\"Add guest\",\"blocks\":[{\"type\":\"form\",\"slot\":\"guests\",\"title\":\"New guest\",\"submit\":\"Save guest\",\"then\":\"home\",\"fields\":[{\"col\":\"name\",\"label\":\"Name\",\"placeholder\":\"Name or family\"},{\"col\":\"side\",\"label\":\"Side\"},{\"col\":\"grp\",\"label\":\"Group\",\"optional\":true},{\"col\":\"status\",\"label\":\"RSVP\"},{\"col\":\"party\",\"label\":\"People in party\",\"control\":\"stepper\",\"min\":1,\"max\":20,\"step\":1},{\"col\":\"meal\",\"label\":\"Meal\",\"optional\":true},{\"col\":\"notes\",\"label\":\"Notes\",\"optional\":true}]}]}]}\n```"
   }
  ]
 },
 {
  "key": "gen-bills-due",
  "generated": true,
  "preinstall": false,
  "run": {
   "date": "2026-12-06",
   "version": "0.5.1",
   "model": "claude-sonnet-5-5"
  },
  "spec": {
   "name": "Bills Due",
   "icon": "🧾",
   "color": "#c2410c",
   "description": "See which bills are due soon and tick them off when paid.",
   "minVersion": "0.5.0",
   "needs": [
    {
     "slot": "bills",
     "label": "Bills",
     "access": "delete",
     "columns": [
      {
       "key": "name",
       "kind": "text",
       "label": "Bill"
      },
      {
       "key": "amount",
       "kind": "number",
       "label": "Amount",
       "format": "currency"
      },
      {
       "key": "due",
       "kind": "date",
       "label": "Due date"
      },
      {
       "key": "category",
       "kind": "choice",
       "label": "Category",
       "options": [
        "Housing",
        "Utilities",
        "Phone",
        "Insurance",
        "Subscription",
        "Other"
       ]
      },
      {
       "key": "paid",
       "kind": "boolean",
       "label": "Paid",
       "default": 0
      }
     ]
    }
   ],
   "screens": [
    {
     "id": "home",
     "title": "Bills due",
     "blocks": [
      {
       "type": "stats",
       "slot": "bills",
       "title": "Still to pay",
       "where": [
        {
         "col": "paid",
         "op": "eq",
         "value": 0
        }
       ],
       "items": [
        {
         "label": "Unpaid bills",
         "agg": "count"
        },
        {
         "label": "Total owed",
         "agg": "sum",
         "col": "amount"
        }
       ]
      },
      {
       "type": "button",
       "label": "Add a bill",
       "to": "add",
       "style": "primary"
      },
      {
       "type": "collection",
       "slot": "bills",
       "sort": {
        "col": "due",
        "dir": "asc"
       },
       "where": [
        {
         "col": "paid",
         "op": "eq",
         "value": 0
        }
       ],
       "limit": 50,
       "empty": "Nothing due. All paid up!",
       "template": {
        "type": "line",
        "title": "$row.name",
        "subtitle": "$row.due",
        "value": "$row.amount",
        "children": [
         {
          "type": "toggle",
          "col": "paid"
         },
         {
          "type": "action",
          "label": "Delete",
          "op": "delete",
          "target": "row",
          "style": "link",
          "confirm": true
         }
        ]
       }
      },
      {
       "type": "button",
       "label": "Paid bills",
       "to": "paid",
       "style": "link"
      }
     ]
    },
    {
     "id": "add",
     "title": "Add a bill",
     "blocks": [
      {
       "type": "form",
       "slot": "bills",
       "title": "New bill",
       "submit": "Save bill",
       "then": "home",
       "fields": [
        {
         "col": "name",
         "label": "Bill",
         "placeholder": "Electricity",
         "suggest": true
        },
        {
         "col": "amount",
         "label": "Amount",
         "min": 0,
         "step": 1
        },
        {
         "col": "due",
         "label": "Due date"
        },
        {
         "col": "category",
         "label": "Category"
        }
       ]
      }
     ]
    },
    {
     "id": "paid",
     "title": "Paid bills",
     "blocks": [
      {
       "type": "search",
       "slot": "bills",
       "cols": [
        "name"
       ],
       "placeholder": "Search bills"
      },
      {
       "type": "list",
       "slot": "bills",
       "title": "Paid",
       "where": [
        {
         "col": "paid",
         "op": "eq",
         "value": 1
        }
       ],
       "cols": {
        "title": "name",
        "subtitle": "due",
        "value": "amount"
       },
       "sort": {
        "col": "due",
        "dir": "desc"
       },
       "limit": 50,
       "edit": true
      }
     ]
    }
   ]
  },
  "chat": [
   {
    "role": "user",
    "text": "which of my bills are due soon"
   },
   {
    "role": "agent",
    "text": "I built Bills Due: home shows what's unpaid and what it totals, with the earliest due dates first, so overdue bills sit at the top. Tick a bill off when you've paid it and it moves to a Paid screen. I assumed each bill has a name, amount, due date and category, and that you add each one separately, with no repeating bills. Tell me if you'd like anything different."
   }
  ]
 },
 {
  "key": "gen-workout",
  "generated": true,
  "preinstall": false,
  "spec": {
   "name": "Workout Log",
   "icon": "🏋️",
   "color": "#2b8a3e",
   "description": "Log strength and cardio workouts and track your progress.",
   "needs": [
    {
     "slot": "sessions",
     "label": "Workouts",
     "access": "write",
     "flow": {
      "start": "started_at",
      "end": "ended_at",
      "screen": "active"
     },
     "columns": [
      {
       "key": "started_at",
       "kind": "datetime",
       "label": "Started"
      },
      {
       "key": "ended_at",
       "kind": "datetime",
       "label": "Finished"
      },
      {
       "key": "notes",
       "kind": "text",
       "label": "Notes"
      }
     ]
    },
    {
     "slot": "sets",
     "label": "Strength sets",
     "access": "write",
     "columns": [
      {
       "key": "session",
       "kind": "ref",
       "to": "sessions",
       "label": "Workout"
      },
      {
       "key": "at",
       "kind": "datetime",
       "label": "Time"
      },
      {
       "key": "muscle_group",
       "kind": "text",
       "label": "Muscle group"
      },
      {
       "key": "exercise",
       "kind": "text",
       "label": "Exercise"
      },
      {
       "key": "weight",
       "kind": "number",
       "label": "Weight"
      },
      {
       "key": "reps",
       "kind": "number",
       "label": "Reps"
      },
      {
       "key": "notes",
       "kind": "text",
       "label": "Notes"
      }
     ]
    },
    {
     "slot": "cardio",
     "label": "Cardio",
     "access": "write",
     "columns": [
      {
       "key": "session",
       "kind": "ref",
       "to": "sessions",
       "label": "Workout"
      },
      {
       "key": "at",
       "kind": "datetime",
       "label": "Time"
      },
      {
       "key": "activity",
       "kind": "text",
       "label": "Activity"
      },
      {
       "key": "minutes",
       "kind": "number",
       "label": "Minutes"
      },
      {
       "key": "distance",
       "kind": "number",
       "label": "Distance"
      },
      {
       "key": "notes",
       "kind": "text",
       "label": "Notes"
      }
     ]
    }
   ],
   "tabs": [
    {
     "screen": "home",
     "label": "Training",
     "icon": "🏋️"
    },
    {
     "screen": "history",
     "label": "History",
     "icon": "🕘"
    },
    {
     "screen": "progress",
     "label": "Progress",
     "icon": "📈"
    }
   ],
   "screens": [
    {
     "id": "home",
     "title": "Training",
     "blocks": [
      {
       "type": "stats",
       "slot": "sessions",
       "range": {
        "col": "started_at",
        "period": "week"
       },
       "items": [
        {
         "label": "Workouts this week",
         "agg": "count"
        }
       ]
      },
      {
       "type": "stats",
       "slot": "sets",
       "range": {
        "col": "at",
        "period": "week"
       },
       "items": [
        {
         "label": "Sets this week",
         "agg": "count"
        },
        {
         "label": "Best weight",
         "agg": "max",
         "col": "weight"
        }
       ]
      },
      {
       "type": "stats",
       "slot": "cardio",
       "range": {
        "col": "at",
        "period": "week"
       },
       "items": [
        {
         "label": "Cardio minutes",
         "agg": "sum",
         "col": "minutes"
        },
        {
         "label": "Distance",
         "agg": "sum",
         "col": "distance"
        }
       ]
      },
      {
       "type": "button",
       "label": "Start workout",
       "action": "start",
       "slot": "sessions",
       "style": "primary"
      },
      {
       "type": "list",
       "slot": "sessions",
       "title": "Recent workouts",
       "cols": {
        "title": "started_at",
        "subtitle": "notes"
       },
       "sort": {
        "col": "started_at",
        "dir": "desc"
       },
       "limit": 3,
       "open": "session_detail"
      }
     ]
    },
    {
     "id": "active",
     "title": "Workout",
     "blocks": [
      {
       "type": "form",
       "slot": "sets",
       "title": "Log a set",
       "submit": "Save set",
       "scope": "open",
       "fields": [
        {
         "col": "muscle_group",
         "label": "Muscle group",
         "options": [
          "Upper body",
          "Lower body",
          "Legs",
          "Core",
          "Full body"
         ]
        },
        {
         "col": "exercise",
         "label": "Exercise",
         "placeholder": "Bench press",
         "suggest": true
        },
        {
         "col": "weight",
         "label": "Weight",
         "min": 0,
         "step": 0.5,
         "optional": true
        },
        {
         "col": "reps",
         "label": "Reps",
         "min": 0
        },
        {
         "col": "at",
         "label": "Time"
        },
        {
         "col": "notes",
         "label": "Notes",
         "placeholder": "Felt easy, add weight next time",
         "optional": true
        }
       ]
      },
      {
       "type": "list",
       "slot": "sets",
       "title": "Sets this workout",
       "scope": "open",
       "edit": true,
       "cols": {
        "title": "exercise",
        "subtitle": "reps",
        "value": "weight"
       },
       "sort": {
        "col": "at",
        "dir": "desc"
       },
       "limit": 50
      },
      {
       "type": "list",
       "slot": "cardio",
       "title": "Cardio this workout",
       "scope": "open",
       "edit": true,
       "cols": {
        "title": "activity",
        "subtitle": "minutes",
        "value": "distance"
       },
       "sort": {
        "col": "at",
        "dir": "desc"
       },
       "limit": 20
      },
      {
       "type": "button",
       "label": "Log cardio",
       "to": "log_cardio",
       "style": "secondary"
      },
      {
       "type": "button",
       "label": "Finish workout",
       "action": "finish",
       "slot": "sessions",
       "style": "primary"
      }
     ]
    },
    {
     "id": "log_cardio",
     "title": "Log cardio",
     "blocks": [
      {
       "type": "form",
       "slot": "cardio",
       "title": "Cardio",
       "submit": "Save cardio",
       "scope": "open",
       "then": "back",
       "fields": [
        {
         "col": "activity",
         "label": "Activity",
         "placeholder": "Run",
         "suggest": true
        },
        {
         "col": "minutes",
         "label": "Minutes",
         "min": 0,
         "step": 1
        },
        {
         "col": "distance",
         "label": "Distance",
         "min": 0,
         "step": 0.1,
         "optional": true
        },
        {
         "col": "at",
         "label": "Time"
        },
        {
         "col": "notes",
         "label": "Notes",
         "placeholder": "Incline 5, intervals",
         "optional": true
        }
       ]
      }
     ]
    },
    {
     "id": "session_detail",
     "title": "Workout",
     "blocks": [
      {
       "type": "stats",
       "slot": "sets",
       "scope": "row",
       "items": [
        {
         "label": "Sets",
         "agg": "count"
        },
        {
         "label": "Top weight",
         "agg": "max",
         "col": "weight"
        },
        {
         "label": "Total reps",
         "agg": "sum",
         "col": "reps"
        }
       ]
      },
      {
       "type": "list",
       "slot": "sets",
       "title": "Sets",
       "scope": "row",
       "edit": true,
       "cols": {
        "title": "exercise",
        "subtitle": "reps",
        "value": "weight"
       },
       "sort": {
        "col": "at",
        "dir": "asc"
       },
       "limit": 100
      },
      {
       "type": "stats",
       "slot": "cardio",
       "scope": "row",
       "items": [
        {
         "label": "Cardio minutes",
         "agg": "sum",
         "col": "minutes"
        },
        {
         "label": "Distance",
         "agg": "sum",
         "col": "distance"
        }
       ]
      },
      {
       "type": "list",
       "slot": "cardio",
       "title": "Cardio",
       "scope": "row",
       "edit": true,
       "cols": {
        "title": "activity",
        "subtitle": "minutes",
        "value": "distance"
       },
       "sort": {
        "col": "at",
        "dir": "asc"
       },
       "limit": 50
      }
     ]
    },
    {
     "id": "history",
     "title": "History",
     "blocks": [
      {
       "type": "filter",
       "slot": "sessions",
       "col": "started_at",
       "periods": [
        "month",
        "week",
        "year",
        "all"
       ]
      },
      {
       "type": "list",
       "slot": "sessions",
       "title": "All workouts",
       "rule": true,
       "edit": true,
       "cols": {
        "title": "started_at",
        "subtitle": "notes"
       },
       "sort": {
        "col": "started_at",
        "dir": "desc"
       },
       "limit": 50,
       "open": "session_detail"
      }
     ]
    },
    {
     "id": "progress",
     "title": "Progress",
     "blocks": [
      {
       "type": "filter",
       "slot": "sets",
       "col": "exercise"
      },
      {
       "type": "chart",
       "slot": "sets",
       "title": "Weight over time",
       "kind": "line",
       "x": "at",
       "y": "weight"
      },
      {
       "type": "chart",
       "slot": "sets",
       "title": "Sets by muscle group",
       "kind": "bar",
       "x": "muscle_group",
       "groupBy": "value",
       "agg": "count"
      },
      {
       "type": "filter",
       "slot": "cardio",
       "col": "at",
       "periods": [
        "last90",
        "year",
        "all"
       ]
      },
      {
       "type": "chart",
       "slot": "cardio",
       "title": "Cardio minutes by month",
       "kind": "bar",
       "x": "at",
       "y": "minutes",
       "groupBy": "month",
       "agg": "sum"
      }
     ]
    }
   ]
  },
  "chat": [
   {
    "role": "user",
    "text": "want a workout app, I do cardio, upper body, lower body, and legs usually. So I need a way to track my workouts and see progress in my workouts. I want to save workouts really specifically and effectively. Keep in mind normal app dev practices and lifecycles and pages."
   },
   {
    "role": "agent",
    "text": "I built Workout Log. You start a workout, log strength sets and cardio as you go, then finish it. Afterwards you can browse past workouts and see progress per exercise plus your cardio distance over time. I assumed each set is tagged Upper body, Lower body, Legs, Core or Full body, that weight is in your own unit, and that cardio is logged as minutes plus an optional distance. Tell me if you'd like it organised differently."
   }
  ]
 },
 {
  "key": "gen-plants",
  "generated": true,
  "preinstall": false,
  "spec": {
   "name": "Plant Care",
   "icon": "🪴",
   "color": "#2f9e44",
   "description": "Log watering, feeding and repotting for each of your houseplants.",
   "needs": [
    {
     "slot": "plants",
     "label": "Plants",
     "access": "write",
     "columns": [
      {
       "key": "name",
       "kind": "text",
       "label": "Name"
      },
      {
       "key": "species",
       "kind": "text",
       "label": "Species"
      },
      {
       "key": "location",
       "kind": "text",
       "label": "Location"
      },
      {
       "key": "acquired",
       "kind": "date",
       "label": "Acquired"
      },
      {
       "key": "notes",
       "kind": "text",
       "label": "Notes"
      }
     ]
    },
    {
     "slot": "care",
     "label": "Care log",
     "access": "write",
     "columns": [
      {
       "key": "plant",
       "kind": "ref",
       "to": "plants",
       "label": "Plant"
      },
      {
       "key": "at",
       "kind": "datetime",
       "label": "Time"
      },
      {
       "key": "action",
       "kind": "text",
       "label": "Action"
      },
      {
       "key": "amount",
       "kind": "number",
       "label": "Amount (ml)"
      },
      {
       "key": "notes",
       "kind": "text",
       "label": "Notes"
      }
     ]
    }
   ],
   "tabs": [
    {
     "screen": "home",
     "label": "Plants",
     "icon": "🪴"
    },
    {
     "screen": "history",
     "label": "History",
     "icon": "🕘"
    },
    {
     "screen": "insights",
     "label": "Insights",
     "icon": "📊"
    }
   ],
   "screens": [
    {
     "id": "home",
     "title": "My Plants",
     "blocks": [
      {
       "type": "stats",
       "slot": "care",
       "range": {
        "col": "at",
        "period": "week"
       },
       "items": [
        {
         "label": "Care this week",
         "agg": "count"
        }
       ]
      },
      {
       "type": "stats",
       "slot": "care",
       "range": {
        "col": "at",
        "period": "week"
       },
       "where": [
        {
         "col": "action",
         "op": "eq",
         "value": "Water"
        }
       ],
       "items": [
        {
         "label": "Waterings this week",
         "agg": "count"
        }
       ]
      },
      {
       "type": "note",
       "text": "Tap a plant to log watering, feeding and more."
      },
      {
       "type": "list",
       "slot": "plants",
       "title": "Plants",
       "cols": {
        "title": "name",
        "subtitle": "location",
        "value": "species"
       },
       "sort": {
        "col": "name",
        "dir": "asc"
       },
       "limit": 100,
       "open": "plant_detail",
       "edit": true
      },
      {
       "type": "button",
       "label": "Add plant",
       "to": "add_plant",
       "style": "primary"
      }
     ]
    },
    {
     "id": "add_plant",
     "title": "New plant",
     "blocks": [
      {
       "type": "form",
       "slot": "plants",
       "title": "Add a plant",
       "submit": "Save plant",
       "then": "back",
       "fields": [
        {
         "col": "name",
         "label": "Name",
         "placeholder": "Kitchen monstera"
        },
        {
         "col": "species",
         "label": "Species",
         "placeholder": "Monstera deliciosa",
         "suggest": true,
         "optional": true
        },
        {
         "col": "location",
         "label": "Location",
         "placeholder": "Living room window",
         "suggest": true,
         "optional": true
        },
        {
         "col": "acquired",
         "label": "Acquired",
         "optional": true
        },
        {
         "col": "notes",
         "label": "Notes",
         "optional": true
        }
       ]
      }
     ]
    },
    {
     "id": "plant_detail",
     "title": "Plant",
     "blocks": [
      {
       "type": "stats",
       "slot": "care",
       "scope": "row",
       "items": [
        {
         "label": "Care entries",
         "agg": "count"
        },
        {
         "label": "Total water (ml)",
         "agg": "sum",
         "col": "amount"
        }
       ]
      },
      {
       "type": "form",
       "slot": "care",
       "title": "Log care",
       "submit": "Save",
       "scope": "row",
       "fields": [
        {
         "col": "action",
         "label": "Action",
         "options": [
          "Water",
          "Fertilize",
          "Repot",
          "Prune",
          "Mist",
          "Pest treatment",
          "Rotate"
         ]
        },
        {
         "col": "at",
         "label": "Time"
        },
        {
         "col": "amount",
         "label": "Amount (ml)",
         "min": 0,
         "step": 10,
         "optional": true
        },
        {
         "col": "notes",
         "label": "Notes",
         "placeholder": "Soil was bone dry",
         "optional": true
        }
       ]
      },
      {
       "type": "list",
       "slot": "care",
       "title": "Care history",
       "scope": "row",
       "edit": true,
       "cols": {
        "title": "action",
        "subtitle": "notes",
        "value": "at"
       },
       "sort": {
        "col": "at",
        "dir": "desc"
       },
       "limit": 50
      }
     ]
    },
    {
     "id": "history",
     "title": "History",
     "blocks": [
      {
       "type": "filter",
       "slot": "care",
       "col": "action"
      },
      {
       "type": "list",
       "slot": "care",
       "title": "All care",
       "rule": true,
       "edit": true,
       "cols": {
        "title": "action",
        "subtitle": "notes",
        "value": "at"
       },
       "sort": {
        "col": "at",
        "dir": "desc"
       },
       "limit": 50
      }
     ]
    },
    {
     "id": "insights",
     "title": "Insights",
     "blocks": [
      {
       "type": "filter",
       "slot": "care",
       "col": "at",
       "periods": [
        "last30",
        "last90",
        "year",
        "all"
       ]
      },
      {
       "type": "stats",
       "slot": "care",
       "items": [
        {
         "label": "Care entries",
         "agg": "count"
        },
        {
         "label": "Water given (ml)",
         "agg": "sum",
         "col": "amount"
        }
       ]
      },
      {
       "type": "chart",
       "slot": "care",
       "title": "Care by action",
       "kind": "bar",
       "x": "action",
       "groupBy": "value",
       "agg": "count"
      },
      {
       "type": "chart",
       "slot": "plants",
       "title": "Plants by location",
       "kind": "bar",
       "x": "location",
       "groupBy": "value",
       "agg": "count"
      }
     ]
    }
   ]
  },
  "chat": [
   {
    "role": "user",
    "text": "plant care tracker, watering fertilizer and stuff for my houseplants"
   },
   {
    "role": "agent",
    "text": "Built Plant Care: add your plants, tap one to log watering, fertilizing, repotting and more, then browse everything in History and see your habits in Insights. I assumed each care entry belongs to one plant and that amounts (like ml of water) are optional. Reminders and \"due for water\" alerts aren't possible yet. Tell me if you track plants differently."
   }
  ]
 },
 {
  "key": "gen-money",
  "generated": true,
  "preinstall": false,
  "spec": {
   "name": "Spending",
   "icon": "💸",
   "color": "#1c7ed6",
   "description": "Log expenses and see where your money goes.",
   "needs": [
    {
     "slot": "expenses",
     "label": "Expenses",
     "access": "write",
     "columns": [
      {
       "key": "date",
       "kind": "date",
       "label": "Date"
      },
      {
       "key": "amount",
       "kind": "number",
       "label": "Amount",
       "format": "currency"
      },
      {
       "key": "category",
       "kind": "text",
       "label": "Category"
      },
      {
       "key": "note",
       "kind": "text",
       "label": "Note"
      }
     ]
    }
   ],
   "tabs": [
    {
     "screen": "home",
     "label": "Home",
     "icon": "🏠"
    },
    {
     "screen": "history",
     "label": "History",
     "icon": "🕘"
    },
    {
     "screen": "insights",
     "label": "Insights",
     "icon": "📊"
    }
   ],
   "screens": [
    {
     "id": "home",
     "title": "Spending",
     "blocks": [
      {
       "type": "stats",
       "slot": "expenses",
       "title": "This month",
       "range": {
        "col": "date",
        "period": "month"
       },
       "items": [
        {
         "label": "Total spent",
         "agg": "sum",
         "col": "amount"
        },
        {
         "label": "Largest",
         "agg": "max",
         "col": "amount"
        },
        {
         "label": "Entries",
         "agg": "count"
        }
       ]
      },
      {
       "type": "button",
       "label": "Add expense",
       "to": "add",
       "style": "primary"
      },
      {
       "type": "list",
       "slot": "expenses",
       "title": "Recent",
       "cols": {
        "title": "category",
        "subtitle": "note",
        "value": "amount"
       },
       "sort": {
        "col": "date",
        "dir": "desc"
       },
       "limit": 5,
       "edit": true
      }
     ]
    },
    {
     "id": "add",
     "title": "Add expense",
     "blocks": [
      {
       "type": "form",
       "slot": "expenses",
       "title": "New expense",
       "submit": "Save",
       "then": "back",
       "fields": [
        {
         "col": "amount",
         "label": "Amount",
         "placeholder": "12.50",
         "min": 0,
         "step": 0.01
        },
        {
         "col": "category",
         "label": "Category",
         "options": [
          "Groceries",
          "Eating out",
          "Transport",
          "Housing",
          "Bills",
          "Shopping",
          "Health",
          "Fun",
          "Other"
         ],
         "suggest": true
        },
        {
         "col": "date",
         "label": "Date"
        },
        {
         "col": "note",
         "label": "Note",
         "placeholder": "What was it?",
         "optional": true
        }
       ]
      }
     ]
    },
    {
     "id": "history",
     "title": "History",
     "blocks": [
      {
       "type": "filter",
       "slot": "expenses",
       "col": "category"
      },
      {
       "type": "filter",
       "slot": "expenses",
       "col": "date",
       "periods": [
        "month",
        "last90",
        "year",
        "all"
       ]
      },
      {
       "type": "stats",
       "slot": "expenses",
       "items": [
        {
         "label": "Total",
         "agg": "sum",
         "col": "amount"
        },
        {
         "label": "Entries",
         "agg": "count"
        }
       ]
      },
      {
       "type": "list",
       "slot": "expenses",
       "title": "All expenses",
       "cols": {
        "title": "category",
        "subtitle": "note",
        "value": "amount"
       },
       "sort": {
        "col": "date",
        "dir": "desc"
       },
       "limit": 50,
       "rule": true,
       "edit": true
      }
     ]
    },
    {
     "id": "insights",
     "title": "Insights",
     "blocks": [
      {
       "type": "filter",
       "slot": "expenses",
       "col": "date",
       "periods": [
        "month",
        "last90",
        "year",
        "all"
       ]
      },
      {
       "type": "chart",
       "slot": "expenses",
       "title": "Spending by category",
       "kind": "bar",
       "x": "category",
       "y": "amount",
       "groupBy": "value",
       "agg": "sum"
      },
      {
       "type": "chart",
       "slot": "expenses",
       "title": "Spending by month",
       "kind": "bar",
       "x": "date",
       "y": "amount",
       "groupBy": "month",
       "agg": "sum"
      },
      {
       "type": "list",
       "slot": "expenses",
       "title": "Biggest expenses",
       "cols": {
        "title": "category",
        "subtitle": "note",
        "value": "amount"
       },
       "sort": {
        "col": "amount",
        "dir": "desc"
       },
       "limit": 5,
       "edit": true
      }
     ]
    }
   ]
  },
  "chat": [
   {
    "role": "user",
    "text": "where does my money go"
   },
   {
    "role": "agent",
    "text": "I built Spending: add an expense in a few taps, see this month's total at a glance, and open Insights to see which categories and months take the most money. I assumed one entry per expense with an amount, a category, a date and an optional note, and that you track spending only, not income. Tell me if you want different categories or anything else changed."
   }
  ]
 },
 {
  "key": "gen-habits",
  "generated": true,
  "preinstall": false,
  "spec": {
   "name": "Habit Tracker",
   "icon": "✅",
   "color": "#7048e8",
   "description": "Check in your habits daily and see how consistent you are.",
   "needs": [
    {
     "slot": "checkins",
     "label": "Habit check-ins",
     "access": "write",
     "columns": [
      {
       "key": "day",
       "kind": "date",
       "label": "Day"
      },
      {
       "key": "habit",
       "kind": "text",
       "label": "Habit"
      },
      {
       "key": "note",
       "kind": "text",
       "label": "Note"
      }
     ]
    }
   ],
   "tabs": [
    {
     "screen": "home",
     "label": "Today",
     "icon": "✅"
    },
    {
     "screen": "history",
     "label": "History",
     "icon": "🕘"
    },
    {
     "screen": "progress",
     "label": "Progress",
     "icon": "📈"
    }
   ],
   "screens": [
    {
     "id": "home",
     "title": "Today",
     "blocks": [
      {
       "type": "stats",
       "slot": "checkins",
       "range": {
        "col": "day",
        "period": "week"
       },
       "items": [
        {
         "label": "Check-ins this week",
         "agg": "count"
        }
       ]
      },
      {
       "type": "stats",
       "slot": "checkins",
       "range": {
        "col": "day",
        "period": "month"
       },
       "items": [
        {
         "label": "Check-ins this month",
         "agg": "count"
        }
       ]
      },
      {
       "type": "button",
       "label": "Check in",
       "to": "checkin",
       "style": "primary"
      },
      {
       "type": "list",
       "slot": "checkins",
       "title": "Recent check-ins",
       "cols": {
        "title": "habit",
        "subtitle": "note",
        "value": "day"
       },
       "sort": {
        "col": "day",
        "dir": "desc"
       },
       "limit": 5,
       "edit": true
      }
     ]
    },
    {
     "id": "checkin",
     "title": "Check in",
     "blocks": [
      {
       "type": "form",
       "slot": "checkins",
       "title": "Check in a habit",
       "submit": "Done",
       "then": "back",
       "fields": [
        {
         "col": "habit",
         "label": "Habit",
         "placeholder": "Read 20 minutes",
         "suggest": true
        },
        {
         "col": "day",
         "label": "Day"
        },
        {
         "col": "note",
         "label": "Note",
         "placeholder": "How it went",
         "optional": true
        }
       ]
      }
     ]
    },
    {
     "id": "history",
     "title": "History",
     "blocks": [
      {
       "type": "filter",
       "slot": "checkins",
       "col": "habit"
      },
      {
       "type": "filter",
       "slot": "checkins",
       "col": "day",
       "periods": [
        "all",
        "week",
        "month",
        "last30"
       ]
      },
      {
       "type": "list",
       "slot": "checkins",
       "title": "All check-ins",
       "rule": true,
       "edit": true,
       "cols": {
        "title": "habit",
        "subtitle": "note",
        "value": "day"
       },
       "sort": {
        "col": "day",
        "dir": "desc"
       },
       "limit": 50
      }
     ]
    },
    {
     "id": "progress",
     "title": "Progress",
     "blocks": [
      {
       "type": "filter",
       "slot": "checkins",
       "col": "day",
       "periods": [
        "year",
        "last90",
        "last30",
        "all"
       ]
      },
      {
       "type": "stats",
       "slot": "checkins",
       "items": [
        {
         "label": "Total check-ins",
         "agg": "count"
        }
       ]
      },
      {
       "type": "chart",
       "slot": "checkins",
       "title": "Check-ins per month",
       "kind": "bar",
       "x": "day",
       "groupBy": "month",
       "agg": "count"
      },
      {
       "type": "chart",
       "slot": "checkins",
       "title": "Check-ins by habit",
       "kind": "bar",
       "x": "habit",
       "groupBy": "value",
       "agg": "count"
      }
     ]
    }
   ]
  },
  "chat": [
   {
    "role": "user",
    "text": "habit tracker"
   },
   {
    "role": "agent",
    "text": "Built Habit Tracker: tap Check in, pick a habit, and save. Today shows your check-ins this week and this month, History lets you filter by habit and fix mistakes, and Progress charts your consistency by month and by habit. I assumed one check-in means you did a habit once on a day, and that you type habit names freely (they are suggested after the first time) rather than setting them up in advance. Tell me if you'd rather track amounts like minutes or pages."
   }
  ]
 },
 {
  "key": "gen-car",
  "generated": true,
  "preinstall": false,
  "spec": {
   "name": "Car Log",
   "icon": "🚗",
   "color": "#1c7ed6",
   "description": "Log fill-ups and repairs and see what your car costs.",
   "needs": [
    {
     "slot": "fillups",
     "label": "Fuel fill-ups",
     "access": "write",
     "columns": [
      {
       "key": "filled_at",
       "kind": "datetime",
       "label": "Date"
      },
      {
       "key": "odometer",
       "kind": "number",
       "label": "Odometer"
      },
      {
       "key": "amount",
       "kind": "number",
       "label": "Fuel amount"
      },
      {
       "key": "cost",
       "kind": "number",
       "label": "Cost",
       "format": "currency"
      },
      {
       "key": "station",
       "kind": "text",
       "label": "Station"
      },
      {
       "key": "notes",
       "kind": "text",
       "label": "Notes"
      }
     ]
    },
    {
     "slot": "repairs",
     "label": "Repairs and service",
     "access": "write",
     "columns": [
      {
       "key": "done_at",
       "kind": "datetime",
       "label": "Date"
      },
      {
       "key": "odometer",
       "kind": "number",
       "label": "Odometer"
      },
      {
       "key": "item",
       "kind": "text",
       "label": "What was done"
      },
      {
       "key": "category",
       "kind": "text",
       "label": "Category"
      },
      {
       "key": "cost",
       "kind": "number",
       "label": "Cost",
       "format": "currency"
      },
      {
       "key": "shop",
       "kind": "text",
       "label": "Shop"
      },
      {
       "key": "notes",
       "kind": "text",
       "label": "Notes"
      }
     ]
    }
   ],
   "tabs": [
    {
     "screen": "home",
     "label": "Home",
     "icon": "🚗"
    },
    {
     "screen": "fuel",
     "label": "Fuel",
     "icon": "⛽"
    },
    {
     "screen": "repairs",
     "label": "Repairs",
     "icon": "🔧"
    },
    {
     "screen": "costs",
     "label": "Costs",
     "icon": "📊"
    }
   ],
   "screens": [
    {
     "id": "home",
     "title": "My Car",
     "blocks": [
      {
       "type": "stats",
       "slot": "fillups",
       "title": "Fuel this month",
       "range": {
        "col": "filled_at",
        "period": "month"
       },
       "items": [
        {
         "label": "Fuel spend",
         "agg": "sum",
         "col": "cost"
        },
        {
         "label": "Fuel amount",
         "agg": "sum",
         "col": "amount"
        },
        {
         "label": "Fill-ups",
         "agg": "count"
        }
       ]
      },
      {
       "type": "stats",
       "slot": "repairs",
       "title": "Repairs this year",
       "range": {
        "col": "done_at",
        "period": "year"
       },
       "items": [
        {
         "label": "Repair spend",
         "agg": "sum",
         "col": "cost"
        },
        {
         "label": "Repairs",
         "agg": "count"
        }
       ]
      },
      {
       "type": "button",
       "label": "Log fill-up",
       "to": "add_fuel",
       "style": "primary"
      },
      {
       "type": "button",
       "label": "Log repair or service",
       "to": "add_repair",
       "style": "secondary"
      },
      {
       "type": "list",
       "slot": "fillups",
       "title": "Recent fill-ups",
       "cols": {
        "title": "filled_at",
        "subtitle": "station",
        "value": "cost"
       },
       "sort": {
        "col": "filled_at",
        "dir": "desc"
       },
       "limit": 3,
       "edit": true
      }
     ]
    },
    {
     "id": "add_fuel",
     "title": "Log fill-up",
     "blocks": [
      {
       "type": "form",
       "slot": "fillups",
       "title": "New fill-up",
       "submit": "Save fill-up",
       "then": "back",
       "fields": [
        {
         "col": "filled_at",
         "label": "Date"
        },
        {
         "col": "cost",
         "label": "Cost",
         "min": 0,
         "step": 0.01
        },
        {
         "col": "amount",
         "label": "Fuel amount",
         "min": 0,
         "step": 0.01
        },
        {
         "col": "odometer",
         "label": "Odometer",
         "min": 0,
         "optional": true
        },
        {
         "col": "station",
         "label": "Station",
         "placeholder": "Shell Main St",
         "suggest": true,
         "optional": true
        },
        {
         "col": "notes",
         "label": "Notes",
         "optional": true
        }
       ]
      }
     ]
    },
    {
     "id": "add_repair",
     "title": "Log repair",
     "blocks": [
      {
       "type": "form",
       "slot": "repairs",
       "title": "New repair or service",
       "submit": "Save repair",
       "then": "back",
       "fields": [
        {
         "col": "done_at",
         "label": "Date"
        },
        {
         "col": "item",
         "label": "What was done",
         "placeholder": "Oil change",
         "suggest": true
        },
        {
         "col": "category",
         "label": "Category",
         "options": [
          "Maintenance",
          "Repair",
          "Tires",
          "Inspection",
          "Other"
         ]
        },
        {
         "col": "cost",
         "label": "Cost",
         "min": 0,
         "step": 0.01
        },
        {
         "col": "odometer",
         "label": "Odometer",
         "min": 0,
         "optional": true
        },
        {
         "col": "shop",
         "label": "Shop",
         "suggest": true,
         "optional": true
        },
        {
         "col": "notes",
         "label": "Notes",
         "optional": true
        }
       ]
      }
     ]
    },
    {
     "id": "fuel",
     "title": "Fuel",
     "blocks": [
      {
       "type": "filter",
       "slot": "fillups",
       "col": "filled_at",
       "periods": [
        "month",
        "year",
        "all"
       ]
      },
      {
       "type": "stats",
       "slot": "fillups",
       "items": [
        {
         "label": "Spent",
         "agg": "sum",
         "col": "cost"
        },
        {
         "label": "Avg per fill-up",
         "agg": "avg",
         "col": "cost"
        },
        {
         "label": "Fill-ups",
         "agg": "count"
        }
       ]
      },
      {
       "type": "list",
       "slot": "fillups",
       "title": "All fill-ups",
       "rule": true,
       "edit": true,
       "cols": {
        "title": "filled_at",
        "subtitle": "station",
        "value": "cost"
       },
       "sort": {
        "col": "filled_at",
        "dir": "desc"
       },
       "limit": 50
      }
     ]
    },
    {
     "id": "repairs",
     "title": "Repairs",
     "blocks": [
      {
       "type": "filter",
       "slot": "repairs",
       "col": "category"
      },
      {
       "type": "stats",
       "slot": "repairs",
       "items": [
        {
         "label": "Spent",
         "agg": "sum",
         "col": "cost"
        },
        {
         "label": "Entries",
         "agg": "count"
        }
       ]
      },
      {
       "type": "list",
       "slot": "repairs",
       "title": "All repairs and service",
       "rule": true,
       "edit": true,
       "cols": {
        "title": "item",
        "subtitle": "done_at",
        "value": "cost"
       },
       "sort": {
        "col": "done_at",
        "dir": "desc"
       },
       "limit": 50
      },
      {
       "type": "button",
       "label": "Log repair or service",
       "to": "add_repair",
       "style": "secondary"
      }
     ]
    },
    {
     "id": "costs",
     "title": "Costs",
     "blocks": [
      {
       "type": "filter",
       "slot": "fillups",
       "col": "filled_at",
       "periods": [
        "year",
        "last90",
        "all"
       ]
      },
      {
       "type": "chart",
       "slot": "fillups",
       "title": "Fuel spend per month",
       "kind": "bar",
       "x": "filled_at",
       "y": "cost",
       "groupBy": "month",
       "agg": "sum"
      },
      {
       "type": "filter",
       "slot": "repairs",
       "col": "done_at",
       "periods": [
        "year",
        "all"
       ]
      },
      {
       "type": "chart",
       "slot": "repairs",
       "title": "Repair spend per month",
       "kind": "bar",
       "x": "done_at",
       "y": "cost",
       "groupBy": "month",
       "agg": "sum"
      },
      {
       "type": "chart",
       "slot": "repairs",
       "title": "Repair spend by category",
       "kind": "bar",
       "x": "category",
       "y": "cost",
       "groupBy": "value",
       "agg": "sum"
      }
     ]
    }
   ]
  },
  "chat": [
   {
    "role": "user",
    "text": "keep track of my car, gas and repairs"
   },
   {
    "role": "agent",
    "text": "I built Car Log, which keeps fuel fill-ups and repairs side by side. You log either one from home, browse each history, and see what you spend per month on a Costs tab. I assumed you track one car and want the odometer reading, cost and amount of fuel for each fill-up, with repairs sorted into simple categories like maintenance or tires. Tell me if you have several cars or want to track things differently."
   }
  ]
 },
 {
  "key": "gen-sleep-mood",
  "generated": true,
  "preinstall": false,
  "spec": {
   "name": "Sleep & Mood",
   "icon": "🌙",
   "color": "#5f3dc4",
   "description": "Log your sleep and mood daily and see how they trend.",
   "needs": [
    {
     "slot": "days",
     "label": "Daily entries",
     "access": "write",
     "columns": [
      {
       "key": "date",
       "kind": "date",
       "label": "Date"
      },
      {
       "key": "hours",
       "kind": "number",
       "label": "Hours slept"
      },
      {
       "key": "mood",
       "kind": "number",
       "label": "Mood"
      },
      {
       "key": "energy",
       "kind": "number",
       "label": "Energy"
      },
      {
       "key": "note",
       "kind": "text",
       "label": "Note"
      }
     ]
    }
   ],
   "tabs": [
    {
     "screen": "home",
     "label": "Today",
     "icon": "🌙"
    },
    {
     "screen": "history",
     "label": "History",
     "icon": "🕘"
    },
    {
     "screen": "trends",
     "label": "Trends",
     "icon": "📈"
    }
   ],
   "screens": [
    {
     "id": "home",
     "title": "Today",
     "blocks": [
      {
       "type": "stats",
       "slot": "days",
       "title": "This week",
       "range": {
        "col": "date",
        "period": "week"
       },
       "items": [
        {
         "label": "Avg sleep",
         "agg": "avg",
         "col": "hours"
        },
        {
         "label": "Avg mood",
         "agg": "avg",
         "col": "mood"
        },
        {
         "label": "Avg energy",
         "agg": "avg",
         "col": "energy"
        }
       ]
      },
      {
       "type": "button",
       "label": "Log today",
       "to": "log",
       "style": "primary"
      },
      {
       "type": "list",
       "slot": "days",
       "title": "Recent days",
       "cols": {
        "title": "date",
        "subtitle": "note",
        "value": "mood"
       },
       "sort": {
        "col": "date",
        "dir": "desc"
       },
       "limit": 3,
       "edit": true
      }
     ]
    },
    {
     "id": "log",
     "title": "Log today",
     "blocks": [
      {
       "type": "form",
       "slot": "days",
       "title": "How was it?",
       "submit": "Save",
       "then": "back",
       "fields": [
        {
         "col": "date",
         "label": "Date"
        },
        {
         "col": "hours",
         "label": "Hours slept",
         "min": 0,
         "max": 24,
         "step": 0.5
        },
        {
         "col": "mood",
         "label": "Mood (1-5)",
         "min": 1,
         "max": 5,
         "step": 1
        },
        {
         "col": "energy",
         "label": "Energy (1-5)",
         "min": 1,
         "max": 5,
         "step": 1
        },
        {
         "col": "note",
         "label": "Note",
         "placeholder": "Anything worth remembering?",
         "optional": true
        }
       ]
      }
     ]
    },
    {
     "id": "history",
     "title": "History",
     "blocks": [
      {
       "type": "filter",
       "slot": "days",
       "col": "date",
       "periods": [
        "last30",
        "last90",
        "year",
        "all"
       ]
      },
      {
       "type": "stats",
       "slot": "days",
       "items": [
        {
         "label": "Entries",
         "agg": "count"
        },
        {
         "label": "Avg sleep",
         "agg": "avg",
         "col": "hours"
        },
        {
         "label": "Avg mood",
         "agg": "avg",
         "col": "mood"
        }
       ]
      },
      {
       "type": "list",
       "slot": "days",
       "title": "All days",
       "cols": {
        "title": "date",
        "subtitle": "note",
        "value": "mood"
       },
       "sort": {
        "col": "date",
        "dir": "desc"
       },
       "limit": 50,
       "rule": true,
       "edit": true
      }
     ]
    },
    {
     "id": "trends",
     "title": "Trends",
     "blocks": [
      {
       "type": "filter",
       "slot": "days",
       "col": "date",
       "periods": [
        "last30",
        "last90",
        "year",
        "all"
       ]
      },
      {
       "type": "chart",
       "slot": "days",
       "title": "Sleep over time",
       "kind": "line",
       "x": "date",
       "y": "hours"
      },
      {
       "type": "chart",
       "slot": "days",
       "title": "Mood over time",
       "kind": "line",
       "x": "date",
       "y": "mood"
      },
      {
       "type": "chart",
       "slot": "days",
       "title": "Average mood by month",
       "kind": "bar",
       "x": "date",
       "y": "mood",
       "groupBy": "month",
       "agg": "avg"
      },
      {
       "type": "list",
       "slot": "days",
       "title": "Good days (mood 4+)",
       "where": [
        {
         "col": "mood",
         "op": "gte",
         "value": 4
        }
       ],
       "cols": {
        "title": "date",
        "subtitle": "note",
        "value": "hours"
       },
       "sort": {
        "col": "hours",
        "dir": "desc"
       },
       "limit": 20,
       "edit": true
      }
     ]
    }
   ]
  },
  "chat": [
   {
    "role": "user",
    "text": "sleep and mood journal"
   },
   {
    "role": "agent",
    "text": "I built Sleep & Mood, a daily journal where you log hours slept, mood and energy in a few taps. It shows this week's averages, your history and trend charts, including a list of your good days so you can spot what they have in common. I assumed one entry per day with mood and energy on a 1 to 5 scale, rather than tracking bedtime and wake-up times, so tell me if you'd prefer that."
   }
  ]
 },
 {
  "key": "gen-study",
  "generated": true,
  "preinstall": false,
  "spec": {
   "name": "Study Timer",
   "icon": "📚",
   "color": "#5f3dc4",
   "description": "Time your study sessions and track which classes you study.",
   "needs": [
    {
     "slot": "study_sessions",
     "label": "Study sessions",
     "access": "write",
     "flow": {
      "start": "started_at",
      "end": "ended_at",
      "screen": "active"
     },
     "columns": [
      {
       "key": "started_at",
       "kind": "datetime",
       "label": "Started"
      },
      {
       "key": "ended_at",
       "kind": "datetime",
       "label": "Finished"
      },
      {
       "key": "notes",
       "kind": "text",
       "label": "Notes"
      }
     ]
    },
    {
     "slot": "study_topics",
     "label": "Topics studied",
     "access": "write",
     "columns": [
      {
       "key": "session",
       "kind": "ref",
       "to": "study_sessions",
       "label": "Session"
      },
      {
       "key": "at",
       "kind": "datetime",
       "label": "Time"
      },
      {
       "key": "class",
       "kind": "text",
       "label": "Class"
      },
      {
       "key": "topic",
       "kind": "text",
       "label": "Topic"
      },
      {
       "key": "focus",
       "kind": "number",
       "label": "Focus (1-5)"
      }
     ]
    }
   ],
   "tabs": [
    {
     "screen": "home",
     "label": "Study",
     "icon": "📚"
    },
    {
     "screen": "history",
     "label": "History",
     "icon": "🕘"
    },
    {
     "screen": "progress",
     "label": "Progress",
     "icon": "📈"
    }
   ],
   "screens": [
    {
     "id": "home",
     "title": "Study",
     "blocks": [
      {
       "type": "stats",
       "slot": "study_sessions",
       "range": {
        "col": "started_at",
        "period": "week"
       },
       "items": [
        {
         "label": "Sessions this week",
         "agg": "count"
        }
       ]
      },
      {
       "type": "stats",
       "slot": "study_topics",
       "range": {
        "col": "at",
        "period": "week"
       },
       "items": [
        {
         "label": "Topics this week",
         "agg": "count"
        },
        {
         "label": "Avg focus",
         "agg": "avg",
         "col": "focus"
        }
       ]
      },
      {
       "type": "button",
       "label": "Start studying",
       "action": "start",
       "slot": "study_sessions",
       "style": "primary"
      },
      {
       "type": "list",
       "slot": "study_sessions",
       "title": "Recent sessions",
       "cols": {
        "title": "started_at",
        "subtitle": "notes",
        "value": "ended_at"
       },
       "sort": {
        "col": "started_at",
        "dir": "desc"
       },
       "limit": 3,
       "open": "session_detail"
      }
     ]
    },
    {
     "id": "active",
     "title": "Studying",
     "blocks": [
      {
       "type": "note",
       "text": "Your session is running. Log what you're working on, then tap Finish when you're done."
      },
      {
       "type": "form",
       "slot": "study_topics",
       "title": "What are you studying?",
       "submit": "Save",
       "scope": "open",
       "fields": [
        {
         "col": "class",
         "label": "Class",
         "placeholder": "Biology",
         "suggest": true
        },
        {
         "col": "topic",
         "label": "Topic",
         "placeholder": "Cell division",
         "suggest": true,
         "optional": true
        },
        {
         "col": "focus",
         "label": "Focus (1-5)",
         "min": 1,
         "max": 5,
         "step": 1,
         "optional": true
        },
        {
         "col": "at",
         "label": "Time"
        }
       ]
      },
      {
       "type": "list",
       "slot": "study_topics",
       "title": "This session",
       "scope": "open",
       "edit": true,
       "cols": {
        "title": "class",
        "subtitle": "topic",
        "value": "focus"
       },
       "sort": {
        "col": "at",
        "dir": "desc"
       },
       "limit": 50
      },
      {
       "type": "button",
       "label": "Finish session",
       "action": "finish",
       "slot": "study_sessions",
       "style": "primary"
      }
     ]
    },
    {
     "id": "history",
     "title": "History",
     "blocks": [
      {
       "type": "filter",
       "slot": "study_sessions",
       "col": "started_at",
       "periods": [
        "week",
        "month",
        "year",
        "all"
       ]
      },
      {
       "type": "list",
       "slot": "study_sessions",
       "title": "All sessions",
       "rule": true,
       "edit": true,
       "cols": {
        "title": "started_at",
        "subtitle": "notes",
        "value": "ended_at"
       },
       "sort": {
        "col": "started_at",
        "dir": "desc"
       },
       "limit": 50,
       "open": "session_detail"
      }
     ]
    },
    {
     "id": "progress",
     "title": "Progress",
     "blocks": [
      {
       "type": "filter",
       "slot": "study_topics",
       "col": "at",
       "periods": [
        "month",
        "last30",
        "year",
        "all"
       ]
      },
      {
       "type": "filter",
       "slot": "study_topics",
       "col": "class"
      },
      {
       "type": "chart",
       "slot": "study_topics",
       "title": "Topics by class",
       "kind": "bar",
       "x": "class",
       "groupBy": "value",
       "agg": "count"
      },
      {
       "type": "chart",
       "slot": "study_topics",
       "title": "Focus over time",
       "kind": "line",
       "x": "at",
       "y": "focus"
      }
     ]
    },
    {
     "id": "session_detail",
     "title": "Session",
     "blocks": [
      {
       "type": "list",
       "slot": "study_sessions",
       "title": "Session",
       "scope": "row",
       "edit": true,
       "cols": {
        "title": "started_at",
        "subtitle": "notes",
        "value": "ended_at"
       },
       "sort": {
        "col": "started_at",
        "dir": "desc"
       },
       "limit": 1
      },
      {
       "type": "stats",
       "slot": "study_topics",
       "scope": "row",
       "items": [
        {
         "label": "Topics",
         "agg": "count"
        },
        {
         "label": "Avg focus",
         "agg": "avg",
         "col": "focus"
        }
       ]
      },
      {
       "type": "list",
       "slot": "study_topics",
       "title": "What you studied",
       "scope": "row",
       "edit": true,
       "cols": {
        "title": "class",
        "subtitle": "topic",
        "value": "focus"
       },
       "sort": {
        "col": "at",
        "dir": "asc"
       },
       "limit": 100
      }
     ]
    }
   ]
  },
  "chat": [
   {
    "role": "user",
    "text": "I want to time my study sessions for my classes"
   },
   {
    "role": "agent",
    "text": "Built Study Timer: tap Start when you sit down, log the class and topic you're working on, and tap Finish when you're done. History and Progress screens show past sessions and which classes you study most. I assumed one session can cover more than one class, and I added an optional 1-5 focus rating. Tell me if you'd rather pick a single class per session."
   }
  ]
 },
 {
  "key": "gen-bjj",
  "generated": true,
  "preinstall": false,
  "spec": {
   "name": "Jiu Jitsu Log",
   "icon": "🥋",
   "color": "#1c3d7a",
   "description": "Log classes, the techniques you learn and your rolls.",
   "needs": [
    {
     "slot": "classes",
     "label": "Classes",
     "access": "write",
     "columns": [
      {
       "key": "at",
       "kind": "datetime",
       "label": "Date"
      },
      {
       "key": "type",
       "kind": "text",
       "label": "Type"
      },
      {
       "key": "minutes",
       "kind": "number",
       "label": "Mat minutes"
      },
      {
       "key": "focus",
       "kind": "text",
       "label": "Focus"
      },
      {
       "key": "notes",
       "kind": "text",
       "label": "Notes"
      }
     ]
    },
    {
     "slot": "techniques",
     "label": "Techniques learned",
     "access": "write",
     "columns": [
      {
       "key": "class",
       "kind": "ref",
       "to": "classes",
       "label": "Class"
      },
      {
       "key": "name",
       "kind": "text",
       "label": "Technique"
      },
      {
       "key": "position",
       "kind": "text",
       "label": "Position"
      },
      {
       "key": "category",
       "kind": "text",
       "label": "Type"
      },
      {
       "key": "notes",
       "kind": "text",
       "label": "Notes"
      }
     ]
    },
    {
     "slot": "rolls",
     "label": "Rolls",
     "access": "write",
     "columns": [
      {
       "key": "class",
       "kind": "ref",
       "to": "classes",
       "label": "Class"
      },
      {
       "key": "partner",
       "kind": "text",
       "label": "Partner"
      },
      {
       "key": "result",
       "kind": "text",
       "label": "Result"
      },
      {
       "key": "minutes",
       "kind": "number",
       "label": "Minutes"
      },
      {
       "key": "notes",
       "kind": "text",
       "label": "Notes"
      }
     ]
    }
   ],
   "tabs": [
    {
     "screen": "home",
     "label": "Training",
     "icon": "🥋"
    },
    {
     "screen": "history",
     "label": "History",
     "icon": "🕘"
    },
    {
     "screen": "techniques",
     "label": "Techniques",
     "icon": "📖"
    },
    {
     "screen": "progress",
     "label": "Progress",
     "icon": "📈"
    }
   ],
   "screens": [
    {
     "id": "home",
     "title": "Training",
     "blocks": [
      {
       "type": "stats",
       "slot": "classes",
       "range": {
        "col": "at",
        "period": "week"
       },
       "items": [
        {
         "label": "Classes this week",
         "agg": "count"
        },
        {
         "label": "Mat minutes this week",
         "agg": "sum",
         "col": "minutes"
        }
       ]
      },
      {
       "type": "stats",
       "slot": "classes",
       "range": {
        "col": "at",
        "period": "month"
       },
       "items": [
        {
         "label": "Classes this month",
         "agg": "count"
        },
        {
         "label": "Mat minutes this month",
         "agg": "sum",
         "col": "minutes"
        }
       ]
      },
      {
       "type": "button",
       "label": "Log class",
       "to": "log_class",
       "style": "primary"
      },
      {
       "type": "list",
       "slot": "classes",
       "title": "Recent classes",
       "cols": {
        "title": "at",
        "subtitle": "focus",
        "value": "type"
       },
       "sort": {
        "col": "at",
        "dir": "desc"
       },
       "limit": 5,
       "open": "class_detail"
      }
     ]
    },
    {
     "id": "log_class",
     "title": "Log class",
     "blocks": [
      {
       "type": "form",
       "slot": "classes",
       "title": "New class",
       "submit": "Save class",
       "then": "back",
       "fields": [
        {
         "col": "at",
         "label": "Date"
        },
        {
         "col": "type",
         "label": "Type",
         "options": [
          "Gi",
          "No-Gi",
          "Open mat",
          "Private",
          "Competition"
         ]
        },
        {
         "col": "minutes",
         "label": "Mat minutes",
         "min": 0,
         "step": 5,
         "placeholder": "60"
        },
        {
         "col": "focus",
         "label": "Focus",
         "placeholder": "Guard passing",
         "suggest": true,
         "optional": true
        },
        {
         "col": "notes",
         "label": "Notes",
         "optional": true
        }
       ]
      },
      {
       "type": "note",
       "text": "After saving, tap the class in Recent classes to add techniques and rolls."
      }
     ]
    },
    {
     "id": "class_detail",
     "title": "Class",
     "blocks": [
      {
       "type": "list",
       "slot": "techniques",
       "title": "Techniques",
       "scope": "row",
       "edit": true,
       "cols": {
        "title": "name",
        "subtitle": "position",
        "value": "category"
       },
       "sort": {
        "col": "name",
        "dir": "asc"
       },
       "limit": 50
      },
      {
       "type": "form",
       "slot": "techniques",
       "title": "Add technique",
       "submit": "Save technique",
       "scope": "row",
       "fields": [
        {
         "col": "name",
         "label": "Technique",
         "placeholder": "Armbar from guard",
         "suggest": true
        },
        {
         "col": "position",
         "label": "Position",
         "options": [
          "Closed guard",
          "Open guard",
          "Half guard",
          "Mount",
          "Side control",
          "Back",
          "Turtle",
          "Standing"
         ]
        },
        {
         "col": "category",
         "label": "Type",
         "options": [
          "Submission",
          "Sweep",
          "Pass",
          "Escape",
          "Takedown",
          "Control"
         ]
        },
        {
         "col": "notes",
         "label": "Notes",
         "optional": true
        }
       ]
      },
      {
       "type": "list",
       "slot": "rolls",
       "title": "Rolls",
       "scope": "row",
       "edit": true,
       "cols": {
        "title": "partner",
        "subtitle": "result",
        "value": "minutes"
       },
       "sort": {
        "col": "partner",
        "dir": "asc"
       },
       "limit": 50
      },
      {
       "type": "form",
       "slot": "rolls",
       "title": "Add roll",
       "submit": "Save roll",
       "scope": "row",
       "fields": [
        {
         "col": "partner",
         "label": "Partner",
         "suggest": true
        },
        {
         "col": "result",
         "label": "Result",
         "options": [
          "I submitted them",
          "They submitted me",
          "Both",
          "No submissions"
         ]
        },
        {
         "col": "minutes",
         "label": "Minutes",
         "min": 0,
         "step": 1,
         "placeholder": "5"
        },
        {
         "col": "notes",
         "label": "Notes",
         "optional": true
        }
       ]
      }
     ]
    },
    {
     "id": "history",
     "title": "History",
     "blocks": [
      {
       "type": "filter",
       "slot": "classes",
       "col": "at",
       "periods": [
        "month",
        "year",
        "all"
       ]
      },
      {
       "type": "filter",
       "slot": "classes",
       "col": "type"
      },
      {
       "type": "list",
       "slot": "classes",
       "title": "All classes",
       "rule": true,
       "edit": true,
       "cols": {
        "title": "at",
        "subtitle": "focus",
        "value": "type"
       },
       "sort": {
        "col": "at",
        "dir": "desc"
       },
       "limit": 50,
       "open": "class_detail"
      }
     ]
    },
    {
     "id": "techniques",
     "title": "Techniques",
     "blocks": [
      {
       "type": "filter",
       "slot": "techniques",
       "col": "position"
      },
      {
       "type": "filter",
       "slot": "techniques",
       "col": "category"
      },
      {
       "type": "stats",
       "slot": "techniques",
       "items": [
        {
         "label": "Techniques logged",
         "agg": "count"
        }
       ]
      },
      {
       "type": "list",
       "slot": "techniques",
       "title": "Technique library",
       "rule": true,
       "edit": true,
       "cols": {
        "title": "name",
        "subtitle": "position",
        "value": "category"
       },
       "sort": {
        "col": "name",
        "dir": "asc"
       },
       "limit": 200
      }
     ]
    },
    {
     "id": "progress",
     "title": "Progress",
     "blocks": [
      {
       "type": "filter",
       "slot": "classes",
       "col": "at",
       "periods": [
        "year",
        "last90",
        "all"
       ]
      },
      {
       "type": "chart",
       "slot": "classes",
       "title": "Mat minutes per month",
       "kind": "bar",
       "x": "at",
       "y": "minutes",
       "groupBy": "month",
       "agg": "sum"
      },
      {
       "type": "chart",
       "slot": "classes",
       "title": "Classes per month",
       "kind": "bar",
       "x": "at",
       "groupBy": "month",
       "agg": "count"
      },
      {
       "type": "chart",
       "slot": "rolls",
       "title": "Roll results",
       "kind": "bar",
       "x": "result",
       "groupBy": "value",
       "agg": "count"
      },
      {
       "type": "chart",
       "slot": "techniques",
       "title": "Techniques by position",
       "kind": "bar",
       "x": "position",
       "groupBy": "value",
       "agg": "count"
      }
     ]
    }
   ]
  },
  "chat": [
   {
    "role": "user",
    "text": "jiu jitsu training log, classes, rolls and techniques I learn"
   },
   {
    "role": "agent",
    "text": "I built a jiu jitsu log. You log each class with its type and mat time, then open it to add the techniques you learned and the rolls you did. There are also tabs for your class history, a technique library filterable by position, and progress charts. I assumed you log a class after it ends rather than timing it live, and that each roll is recorded with a partner and a result. Tell me if you train or track things differently."
   }
  ]
 }
];
