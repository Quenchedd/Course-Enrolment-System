require "minitest/autorun"
require "tmpdir"
require_relative "../store"

# Run from the project folder with:  ruby test/store_test.rb
class StoreTest < Minitest::Test
  STUDENT = "S1001".freeze

  def setup
    @dir = Dir.mktmpdir
    @path = File.join(@dir, "store.json")
    @store = Store.new(@path)
    @store.sign_in(STUDENT, "Test Student")
  end

  def teardown
    FileUtils.remove_entry(@dir)
  end

  def course(id)
    @store.courses.find { |c| c["id"] == id }
  end

  def test_seed_has_ten_courses_and_one_is_full
    assert_equal 10, @store.courses.size
    full = course(2) # CS204
    assert_equal full["capacity"], full["enrolled"]
  end

  def test_sign_in_keeps_the_first_name_for_an_existing_id
    student = @store.sign_in(STUDENT, "Someone Else")
    assert_equal "Test Student", student["name"]
  end

  def test_enrol_succeeds_and_takes_a_seat
    before = course(1)["enrolled"]
    result = @store.enrol(STUDENT, 1)

    assert result.ok
    assert_equal before + 1, course(1)["enrolled"]
    assert_equal [1], @store.enrolments_for(STUDENT).map { |c| c["id"] }
  end

  def test_cannot_enrol_twice_in_the_same_course
    @store.enrol(STUDENT, 1)
    result = @store.enrol(STUDENT, 1)

    refute result.ok
    assert_equal 409, result.status
    assert_match(/already enrolled/, result.message)
  end

  def test_cannot_enrol_in_a_full_course
    result = @store.enrol(STUDENT, 2)

    refute result.ok
    assert_equal 409, result.status
    assert_match(/is full/, result.message)
  end

  def test_cannot_enrol_in_clashing_courses
    @store.enrol(STUDENT, 1) # CS101, Mon/Wed 09:00
    result = @store.enrol(STUDENT, 8) # BU150, Mon/Wed 09:00

    refute result.ok
    assert_equal 409, result.status
    assert_match(/clashes with CS101/, result.message)
  end

  def test_credit_limit_is_enforced
    # These five do not clash and add up to 17 credits.
    [1, 3, 4, 5, 6].each { |id| assert @store.enrol(STUDENT, id).ok }

    result = @store.enrol(STUDENT, 7) # EN105, 2 credits, would make 19

    refute result.ok
    assert_match(/19 credits/, result.message)
  end

  def test_drop_frees_the_seat_and_cannot_be_repeated
    @store.enrol(STUDENT, 1)
    before = course(1)["enrolled"]

    assert @store.drop(STUDENT, 1).ok
    assert_equal before - 1, course(1)["enrolled"]

    again = @store.drop(STUDENT, 1)
    refute again.ok
    assert_equal 404, again.status
  end

  def test_unknown_student_and_course_are_rejected
    assert_equal 404, @store.enrol("NOBODY1", 1).status
    assert_equal 404, @store.enrol(STUDENT, 999).status
  end

  def test_enrolments_survive_a_restart
    @store.enrol(STUDENT, 1)
    reopened = Store.new(@path)

    assert_equal [1], reopened.enrolments_for(STUDENT).map { |c| c["id"] }
  end
end