require "sinatra"
require "json"
require_relative "store"

set :public_folder, File.join(__dir__, "public")

STORE = Store.new(File.join(__dir__, "data", "store.json"))

helpers do
  def json(data, status = 200)
    halt status, { "Content-Type" => "application/json" }, data.to_json
  end

  def payload
    JSON.parse(request.body.read)
  rescue JSON::ParserError
    json({ error: "We couldn't read that request." }, 400)
  end

  def reply(result)
    if result.ok
      json({ message: result.message })
    else
      json({ error: result.message }, result.status)
    end
  end
end

get "/" do
  send_file File.join(settings.public_folder, "index.html")
end

# --- API -------------------------------------------------------------

get "/api/courses" do
  json({ courses: STORE.courses, max_credits: Store::MAX_CREDITS })
end

post "/api/login" do
  data = payload
  student_id = data["student_id"].to_s.strip.upcase
  name = data["name"].to_s.strip

  unless student_id.match?(/\A[A-Z0-9]{4,12}\z/)
    json({ error: "Student ID must be 4–12 letters or numbers." }, 422)
  end
  json({ error: "Enter your full name." }, 422) if name.empty? || name.length > 80

  json({ student: STORE.sign_in(student_id, name) })
end

get "/api/students/:student_id/enrolments" do
  json({ enrolments: STORE.enrolments_for(params[:student_id].upcase) })
end

post "/api/enrolments" do
  data = payload
  reply STORE.enrol(data["student_id"].to_s.upcase, data["course_id"].to_i)
end

delete "/api/enrolments/:student_id/:course_id" do
  reply STORE.drop(params[:student_id].upcase, params[:course_id].to_i)
end
