# Course enrolment

A small enrolment system: Ruby (Sinatra) API, plain HTML, CSS and JavaScript front end.

## Run it

Needs Ruby 3.1 or newer.

    bundle install
    ruby app.rb

Open http://localhost:4567

## What it does

- Browse courses, search by code, title or lecturer, and hide full classes
- Sign in with a student ID and name (a record is created the first time)
- Enrol in and drop courses
- Rules enforced on the server: no duplicates, no full classes,
  a limit of 18 credits, and no clashing timetable slots

## Files

    app.rb            Routes and JSON API
    store.rb          Data storage and all enrolment rules
    public/index.html Page structure
    public/style.css  Styling
    public/app.js     Front-end behaviour
    data/store.json   Created on first run; delete it to reset

## API

    GET    /api/courses
    POST   /api/login                              { student_id, name }
    GET    /api/students/:student_id/enrolments
    POST   /api/enrolments                         { student_id, course_id }
    DELETE /api/enrolments/:student_id/:course_id

## Before using this for real

This is a learning project. Sign-in has no password, so anyone who knows a
student ID can act as that student, and the JSON file is not suitable for
many users. For production, add real authentication and move to a database
such as SQLite or PostgreSQL (the rules in store.rb can stay as they are).
