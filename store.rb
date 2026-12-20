require "json"
require "fileutils"

# A tiny JSON-file "database" plus every enrolment rule.
# Keeping the rules here (not in the routes) makes them easy to find and test.
class Store
  MAX_CREDITS = 18

  Result = Struct.new(:ok, :status, :message, keyword_init: true)

  def initialize(path)
    @path = path
    @lock = Mutex.new # Puma runs requests on several threads
    FileUtils.mkdir_p(File.dirname(@path))
    write(seed) unless File.exist?(@path)
  end

  # All courses, each with a live "enrolled" head count.
  def courses
    @lock.synchronize do
      db = read
      counts = Hash.new(0)
      db["enrolments"].each { |e| counts[e["course_id"]] += 1 }
      db["courses"].map { |c| c.merge("enrolled" => counts[c["id"]]) }
    end
  end

  # Finds the student, or creates a record the first time they sign in.
  def sign_in(student_id, name)
    @lock.synchronize do
      db = read
      student = db["students"][student_id]
      unless student
        student = { "id" => student_id, "name" => name }
        db["students"][student_id] = student
        write(db)
      end
      student
    end
  end

  # The full course records a student is enrolled in.
  def enrolments_for(student_id)
    @lock.synchronize do
      db = read
      courses_for(db, student_id)
    end
  end

  def enrol(student_id, course_id)
    @lock.synchronize do
      db = read
      student = db["students"][student_id]
      course = db["courses"].find { |c| c["id"] == course_id }

      return failure(404, "We couldn't find your record. Sign in again.") unless student
      return failure(404, "That course doesn't exist.") unless course

      mine = courses_for(db, student_id)

      if mine.any? { |c| c["id"] == course_id }
        return failure(409, "You're already enrolled in #{course['code']}.")
      end

      taken = db["enrolments"].count { |e| e["course_id"] == course_id }
      return failure(409, "#{course['code']} is full.") if taken >= course["capacity"]

      total = mine.sum { |c| c["credits"] } + course["credits"]
      if total > MAX_CREDITS
        return failure(409, "Adding #{course['code']} would take you to #{total} credits. The limit is #{MAX_CREDITS}.")
      end

      clash = mine.find { |c| clashes?(c, course) }
      if clash
        return failure(409, "#{course['code']} clashes with #{clash['code']} (#{clash['days'].join(', ')} #{clash['start']}–#{clash['end']}).")
      end

      db["enrolments"] << { "student_id" => student_id, "course_id" => course_id }
      write(db)
      success("You're enrolled in #{course['code']} #{course['title']}.")
    end
  end

  def drop(student_id, course_id)
    @lock.synchronize do
      db = read
      before = db["enrolments"].size
      db["enrolments"].reject! { |e| e["student_id"] == student_id && e["course_id"] == course_id }
      return failure(404, "You weren't enrolled in that course.") if db["enrolments"].size == before

      write(db)
      course = db["courses"].find { |c| c["id"] == course_id }
      success("You've dropped #{course ? course['code'] : 'the course'}.")
    end
  end

  private

  def success(message) = Result.new(ok: true, status: 200, message: message)
  def failure(status, message) = Result.new(ok: false, status: status, message: message)

  def courses_for(db, student_id)
    ids = db["enrolments"].select { |e| e["student_id"] == student_id }.map { |e| e["course_id"] }
    db["courses"].select { |c| ids.include?(c["id"]) }
  end

  # Two courses clash when they share a day and their times overlap.
  def clashes?(a, b)
    return false if (a["days"] & b["days"]).empty?

    minutes(a["start"]) < minutes(b["end"]) && minutes(b["start"]) < minutes(a["end"])
  end

  def minutes(hhmm)
    h, m = hhmm.split(":").map(&:to_i)
    h * 60 + m
  end

  def read
    JSON.parse(File.read(@path))
  end

  # Write to a temp file, then rename, so a crash can't leave half a file.
  def write(db)
    tmp = "#{@path}.tmp"
    File.write(tmp, JSON.pretty_generate(db))
    File.rename(tmp, @path)
  end

  def seed
    catalog = [
      # id, code, title, instructor, credits, capacity, days, start, end, room, already enrolled
      [1,  "CS101", "Introduction to Programming",   "Dr. Aisha Rahman",   3, 30, %w[Mon Wed], "09:00", "10:30", "B2.01", 24],
      [2,  "CS204", "Data Structures",               "Prof. Daniel Lim",   4, 25, %w[Tue Thu], "09:00", "10:30", "B2.04", 25],
      [3,  "CS310", "Web Application Development",   "Dr. Priya Nair",     3, 24, %w[Mon Wed], "11:00", "12:30", "Lab 3",  17],
      [4,  "MA110", "Calculus I",                    "Dr. Tan Wei Ming",   4, 40, %w[Tue Thu], "11:00", "12:30", "A1.10",  29],
      [5,  "MA220", "Linear Algebra",                "Prof. Sara Ibrahim", 3, 35, %w[Mon Wed], "14:00", "15:30", "A1.12",  11],
      [6,  "PH101", "Physics for Engineers",         "Dr. Kumar Selvam",   4, 28, %w[Fri],     "09:00", "12:00", "Lab 1",  26],
      [7,  "EN105", "Academic Writing",              "Ms. Hannah Lee",     2, 20, %w[Tue Thu], "14:00", "15:30", "C3.02",  15],
      [8,  "BU150", "Principles of Management",      "Dr. Farid Hassan",   3, 40, %w[Mon Wed], "09:00", "10:30", "D1.05",  12],
      [9,  "DS230", "Introduction to Data Analysis", "Dr. Mei Ling Chong", 3, 30, %w[Wed Fri], "13:00", "14:30", "Lab 2",   7],
      [10, "DE140", "Design Thinking Studio",        "Ms. Nurul Aina",     2, 22, %w[Fri],     "13:00", "16:00", "Studio", 8]
    ]

    courses = catalog.map do |id, code, title, instructor, credits, capacity, days, start, finish, room, _|
      { "id" => id, "code" => code, "title" => title, "instructor" => instructor,
        "credits" => credits, "capacity" => capacity, "days" => days,
        "start" => start, "end" => finish, "room" => room }
    end

    # Pretend other students already took some seats.
    enrolments = catalog.flat_map do |row|
      Array.new(row.last) { |i| { "student_id" => "SEED#{row[0]}-#{i}", "course_id" => row[0] } }
    end

    { "courses" => courses, "students" => {}, "enrolments" => enrolments }
  end
end
